// analizarComprobante.js — Verificación Pro de comprobantes de pago con Gemini Vision.
//
// Extrae automáticamente monto, referencia completa, últimos 4 dígitos, banco,
// fecha/hora y posibles señales de fraude/edición, y cruza contra TODAS las
// compras previas de la base de datos para detectar PAGOS REPETIDOS incluso si
// la persona recortó la captura o tomó otra foto del mismo comprobante.
const db = require('./db');

const MODELOS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'];

// Migración segura de columnas en `ventas` (idempotente).
try {
  const cols = db.prepare('PRAGMA table_info(ventas)').all().map((c) => c.name);
  if (!cols.includes('comprobante_ia')) db.exec('ALTER TABLE ventas ADD COLUMN comprobante_ia TEXT');
  if (!cols.includes('referencia_ia')) db.exec('ALTER TABLE ventas ADD COLUMN referencia_ia TEXT');
} catch (e) {
  console.error('[comprobante-ia] error migrando columnas:', e.message);
}

function soloDigitos(v) {
  return String(v || '').replace(/\D/g, '');
}

// Busca pagos repetidos en TODA la base de datos (cualquier sorteo o jugador):
//  1) Misma referencia completa (>= 6 dígitos) en referencia_ia
//  2) Mismos últimos 4 dígitos + mismo monto (tolerancia 0.5 Bs) en los últimos 7 días
function buscarPagoRepetido(ventaId, refCompleta, refUlt4, montoVenta) {
  const refLimpia = soloDigitos(refCompleta);
  if (refLimpia.length >= 6) {
    const row = db
      .prepare(
        `SELECT v.id, v.sorteo_id, v.comprobante_en, v.resolucion, v.monto, j.nombre AS jugador
         FROM ventas v LEFT JOIN jugadores j ON j.id = v.jugador_id
         WHERE v.referencia_ia = ? AND v.id != ? AND (v.estatus != 'cancelado' OR v.resolucion = 'rechazada')
         ORDER BY (v.resolucion = 'rechazada') DESC, v.id ASC LIMIT 1`
      )
      .get(refLimpia, ventaId);
    if (row) {
      return {
        tipo: 'referencia_exacta',
        ventaId: row.id,
        sorteoId: row.sorteo_id,
        jugador: row.jugador || 'N/A',
        fecha: row.comprobante_en,
        verificada: row.resolucion === 'verificada',
        rechazada: row.resolucion === 'rechazada',
        referencia: refLimpia,
      };
    }
  }
  const u4 = soloDigitos(refUlt4).slice(-4);
  if (u4.length === 4 && Number.isFinite(Number(montoVenta))) {
    const row = db
      .prepare(
        `SELECT v.id, v.sorteo_id, v.comprobante_en, v.resolucion, v.monto, j.nombre AS jugador
         FROM ventas v LEFT JOIN jugadores j ON j.id = v.jugador_id
         WHERE (v.referencia = ? OR substr(v.referencia_ia, -4) = ?)
           AND ABS(v.monto - ?) <= 0.5
           AND v.id != ?
           AND (v.estatus != 'cancelado' OR v.resolucion = 'rechazada')
           AND COALESCE(v.comprobante_en, v.fecha) >= datetime('now', '-7 days')
         ORDER BY (v.resolucion = 'rechazada') DESC, v.id ASC LIMIT 1`
      )
      .get(u4, u4, Number(montoVenta), ventaId);
    if (row) {
      return {
        tipo: 'ref4_y_monto',
        ventaId: row.id,
        sorteoId: row.sorteo_id,
        jugador: row.jugador || 'N/A',
        fecha: row.comprobante_en,
        verificada: row.resolucion === 'verificada',
        rechazada: row.resolucion === 'rechazada',
        referencia: u4,
      };
    }
  }
  return null;
}

async function llamarGeminiVision(buffer, mimetype, montoEsperado) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' });
  const prompt = [
    'Analiza esta imagen o PDF de un comprobante de pago bancario (Venezuela: Pago Móvil / transferencia / Zelle / Binance).',
    `Hoy en Venezuela es ${hoy}. El monto esperado de la compra es Bs ${Number(montoEsperado || 0).toFixed(2)}.`,
    'Responde UNICAMENTE con un objeto JSON válido (sin markdown ni texto extra) con estas claves exactas:',
    '{',
    '  "es_comprobante": true o false,',
    '  "estado_bancario": "exitoso" | "fallido" | "pendiente" | "desconocido",',
    '  "monto": número decimal o null (ej: 250.50; convierte formato venezolano 1.250,50 -> 1250.50),',
    '  "moneda": "Bs" | "USD" | "otro",',
    '  "referencia": "solo dígitos del número completo de referencia/operación, o cadena vacía",',
    '  "referencia_ult4": "últimos 4 dígitos de la referencia, o cadena vacía",',
    '  "banco": "nombre corto del banco o plataforma, o cadena vacía",',
    '  "fecha_pago": "YYYY-MM-DD o cadena vacía",',
    '  "hora_pago": "HH:MM o cadena vacía",',
    '  "sospechoso": true o false (true si parece editado, borroso/ilegible, recortado para ocultar datos o no es pago real),',
    '  "motivo_sospecha": "explicación breve en español o cadena vacía"',
    '}',
  ].join('\n');

  const body = {
    contents: [{
      parts: [
        { text: prompt },
        { inlineData: { mimeType: mimetype || 'image/jpeg', data: buffer.toString('base64') } },
      ],
    }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  let ultimoErr = null;
  for (const modelo of MODELOS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) {
        ultimoErr = new Error(`HTTP ${res.status} (${modelo})`);
        continue;
      }
      const data = await res.json();
      const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const limpio = txt.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      const parsed = JSON.parse(limpio);
      return { ...parsed, modelo };
    } catch (e) {
      ultimoErr = e;
    }
  }
  console.error('[comprobante-ia] falló Gemini Vision:', ultimoErr && ultimoErr.message);
  return null;
}

function evaluarResultado(ia, ventaId, montoEsperado) {
  const refCompleta = soloDigitos(ia.referencia);
  const refUlt4 = soloDigitos(ia.referencia_ult4 || refCompleta).slice(-4);
  const montoLeido = ia.monto != null && Number.isFinite(Number(ia.monto)) ? +Number(ia.monto).toFixed(2) : null;
  const esperado = +Number(montoEsperado || 0).toFixed(2);
  const pagoRepetido = buscarPagoRepetido(ventaId, refCompleta, refUlt4, montoLeido != null ? montoLeido : esperado);

  const alertas = [];
  let semaforo = 'ok'; // ok | revisar | rechazar

  if (ia.es_comprobante === false) {
    semaforo = 'rechazar';
    alertas.push('La imagen no parece un comprobante de pago.');
  }
  if (ia.estado_bancario === 'fallido' || ia.estado_bancario === 'pendiente') {
    semaforo = 'rechazar';
    alertas.push(`El banco indica estado "${ia.estado_bancario}".`);
  }
  if (ia.sospechoso) {
    semaforo = 'rechazar';
    alertas.push(ia.motivo_sospecha || 'Comprobante sospechoso o ilegible.');
  }
  if (pagoRepetido) {
    semaforo = 'rechazar';
    alertas.push(
      pagoRepetido.tipo === 'referencia_exacta'
        ? `PAGO REPETIDO: referencia ${pagoRepetido.referencia} ya usada en compra #${pagoRepetido.ventaId} (${pagoRepetido.jugador}, Sorteo #${pagoRepetido.sorteoId}${pagoRepetido.rechazada ? ' — RECHAZADA' : pagoRepetido.verificada ? ' — ya verificada' : ''}).`
        : `POSIBLE PAGO REPETIDO: misma ref. ****${pagoRepetido.referencia} y mismo monto que compra #${pagoRepetido.ventaId} (${pagoRepetido.jugador}, Sorteo #${pagoRepetido.sorteoId}).`
    );
  }
  if (montoLeido == null) {
    if (semaforo === 'ok') semaforo = 'revisar';
    alertas.push('No se pudo leer el monto con claridad.');
  } else if (Math.abs(montoLeido - esperado) > 0.5) {
    if (semaforo === 'ok') semaforo = 'revisar';
    alertas.push(`Monto distinto: comprobante dice Bs ${montoLeido.toFixed(2)} y el pedido es Bs ${esperado.toFixed(2)}.`);
  }
  if (ia.fecha_pago) {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' });
    const diffDias = Math.round((new Date(hoy) - new Date(ia.fecha_pago)) / 86400000);
    if (Number.isFinite(diffDias) && diffDias >= 2) {
      if (semaforo === 'ok') semaforo = 'revisar';
      alertas.push(`Comprobante antiguo (fecha ${ia.fecha_pago}, hace ${diffDias} días).`);
    }
  }
  if (!refUlt4 && semaforo === 'ok') {
    semaforo = 'revisar';
    alertas.push('No se detectó número de referencia.');
  }

  return {
    semaforo,
    esComprobante: ia.es_comprobante !== false,
    estadoBancario: ia.estado_bancario || 'desconocido',
    monto: montoLeido,
    montoEsperado: esperado,
    moneda: ia.moneda || 'Bs',
    referencia: refCompleta,
    referenciaUlt4: refUlt4,
    banco: String(ia.banco || '').slice(0, 60),
    fechaPago: String(ia.fecha_pago || '').slice(0, 20),
    horaPago: String(ia.hora_pago || '').slice(0, 12),
    pagoRepetido,
    alertas,
    modelo: ia.modelo || '',
    analizadoEn: new Date().toISOString(),
  };
}

// Lanza el análisis en segundo plano (no bloquea la respuesta al jugador).
function analizarEnSegundoPlano({ ventaId, buffer, mimetype, montoEsperado, io }) {
  if (!process.env.GEMINI_API_KEY || !buffer) return;
  setImmediate(async () => {
    try {
      const ia = await llamarGeminiVision(buffer, mimetype, montoEsperado);
      if (!ia) return;
      const resultado = evaluarResultado(ia, ventaId, montoEsperado);
      const refCompleta = resultado.referencia || null;
      const refUlt4 = resultado.referenciaUlt4 || null;
      db.prepare(
        `UPDATE ventas
         SET comprobante_ia = ?,
             referencia_ia = COALESCE(?, referencia_ia),
             referencia = COALESCE(NULLIF(referencia, ''), ?)
         WHERE id = ?`
      ).run(JSON.stringify(resultado), refCompleta, refUlt4, ventaId);
      if (io) io.emit('compra-por-verificar', { ventaId, analisisListo: true, semaforo: resultado.semaforo });
    } catch (e) {
      console.error('[comprobante-ia] error analizando venta #' + ventaId + ':', e.message);
    }
  });
}

function leerAnalisis(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

module.exports = { analizarEnSegundoPlano, leerAnalisis, buscarPagoRepetido };
