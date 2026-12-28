// routes/ventas.js
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const { v4: uuid } = require('uuid');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../authMiddleware');
const { registrarLog } = require('../logActividad');
const { resolverComprasVerificadas } = require('../comprasVerificadas');
const { buscarPorNombre, elegirPorNombre } = require('../nombres');
const { enRangoRegalo, cartasRegaloLibres, entregarRegalo, evaluarRegalosAutomaticos } = require('../regalos');

const { analizarEnSegundoPlano, leerAnalisis } = require('../analizarComprobante');
const router = express.Router();

// Comprobantes de pago: imagen (o PDF) de hasta 8 MB, en memoria; se guardan en R2
// (producción) o, si R2 no está configurado (desarrollo local), en disco.
const subirComprobante = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!/^(image\/(png|jpe?g|webp|gif|heic|heif)|application\/pdf)$/.test(file.mimetype)) return cb(new Error('El comprobante debe ser una imagen (png, jpg, webp) o un PDF'));
    cb(null, true);
  },
});
// Huella SHA-256 del archivo del comprobante. Dos archivos idénticos (la misma captura reenviada) dan la misma huella.
function huellaComprobante(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}
// ¿Esa misma imagen ya está en otra compra (de cualquier sorteo)? Cuentan las no canceladas y las RECHAZADAS por el admin
// (un comprobante rechazado queda marcado para siempre); no cuentan las canceladas por el jugador ni vencidas. Prioriza la rechazada.
function compraConMismaImagen(hash, ventaId) {
  if (!hash) return null;
  return db
    .prepare(
      `SELECT v.id, v.sorteo_id, v.comprobante_en, v.resolucion, j.nombre AS jugador
       FROM ventas v LEFT JOIN jugadores j ON j.id = v.jugador_id
       WHERE v.comprobante_hash = ? AND v.id != ? AND (v.estatus != 'cancelado' OR v.resolucion = 'rechazada')
       ORDER BY (v.resolucion = 'rechazada') DESC, v.id ASC LIMIT 1`
    )
    .get(hash, ventaId) || null;
}
// Cada sorteo puede tener su propio tiempo para pagar (ej. uno que se juega dentro de un mes); si no, el general.
const { minutosPagoDe: minutosParaPagar } = require('../salaActiva');
async function guardarComprobante(buffer, mimetype, originalname) {
  const ext = (path.extname(originalname || '').toLowerCase() || '.jpg').replace(/[^.a-z0-9]/g, '').slice(0, 6) || '.jpg';
  const filename = `${uuid()}${ext}`;
  if (process.env.R2_ENDPOINT && process.env.R2_BUCKET) {
    const { r2, BUCKET, PutObjectCommand } = require('../r2');
    await r2.send(new PutObjectCommand({ Bucket: BUCKET, Key: `comprobantes/${filename}`, Body: buffer, ContentType: mimetype }));
  } else {
    const dir = path.join(process.env.DATA_DIR || path.join(__dirname, '..'), 'uploads', 'comprobantes');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, filename), buffer);
  }
  return `/uploads/comprobantes/${filename}`;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- COMPRA DE CARTONES ----------
// Body: { sorteo_id, numeros: [n1, n2, ...] } para selección manual,
// o { sorteo_id, cantidad } para selección al azar.
// El pago se coordina fuera de la app (comprobante enviado al grupo de
// WhatsApp); aquí solo se reserva/confirma la venta.
// Público (sin login): el sorteo con ventas abiertas y cuántas cartas quedan libres, para la tarjeta de compra de la
// pantalla de entrada ("Disponibles: 37"). Las cartas reservadas para regalo no cuentan.
router.get('/oferta', (req, res) => {
  const sorteo = db.prepare("SELECT * FROM sorteos WHERE estatus = 'activo' AND ventas_habilitadas = 1 ORDER BY fecha_hora ASC LIMIT 1").get();
  if (!sorteo) return res.json({ sorteo: null });
  const libres = new Map();
  db.prepare('SELECT grupo, estado FROM cartones WHERE sorteo_id = ? AND es_regalo = 0').all(sorteo.id)
    .forEach((c) => libres.set(c.grupo, (libres.get(c.grupo) ?? true) && c.estado === 'disponible'));
  const disponibles = [...libres.entries()].filter(([g, libre]) => libre && !enRangoRegalo(sorteo, g)).length;
  res.json({ sorteo: { id: sorteo.id, nombre: sorteo.nombre || '', costo: sorteo.costo, tipo_venta: sorteo.tipo_venta, disponibles } });
});

// Compra pendiente de pago de este jugador en este sorteo a la que se le pueden sumar cartas nuevas: la hizo él mismo
// (sus cartas llevan venta_id; lo que asigna el admin no se toca), todavía no mandó comprobante y sigue vigente.
const CARTONES_TIENEN_FIADO = db.prepare('PRAGMA table_info(cartones)').all().some((c) => c.name === 'fiado');
function ordenAbierta(jugadorId, sorteoId) {
  const ventas = db
    .prepare("SELECT * FROM ventas WHERE jugador_id = ? AND sorteo_id = ? AND estatus = 'completado' AND comprobante IS NULL AND resolucion IS NULL ORDER BY id DESC")
    .all(jugadorId, sorteoId);
  for (const v of ventas) {
    if (!ventaPendiente(v)) continue;
    const ids = db
      .prepare(`SELECT id FROM cartones WHERE venta_id = ? AND estado = 'vendido' AND owner_id = ?${CARTONES_TIENEN_FIADO ? ' AND fiado = 0' : ''}`)
      .all(v.id, jugadorId)
      .map((r) => r.id);
    if (ids.length) return { venta: v, ids };
  }
  return null;
}

router.post('/comprar', requireAuth, (req, res) => {
  if (req.user.role !== 'jugador') return res.status(403).json({ error: 'Solo los jugadores pueden apartar cartones' });
  if (req.user.sala) return res.status(403).json({ error: 'Entraste solo a la sala de juego. Para comprar cartones, cierra sesión y entra con tu nombre y WhatsApp.' });
  const { sorteo_id, numeros, cantidad } = req.body;
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteo_id);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  if (sorteo.estatus !== 'activo') return res.status(400).json({ error: 'Este sorteo ya no admite ventas' });
  if (!sorteo.ventas_habilitadas) return res.status(400).json({ error: 'Las ventas de este sorteo todavía no están habilitadas' });

  // Cuando el sorteo vende por combo (tipo_venta > 1), los cartones de un mismo
  // `grupo` deben reservarse siempre juntos — nunca parcialmente.
  let cartones;
  if (Array.isArray(numeros) && numeros.length) {
    const placeholders = numeros.map(() => '?').join(',');
    cartones = db
      .prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND numero IN (${placeholders})`)
      .all(sorteo_id, ...numeros);
    if (cartones.length !== numeros.length) {
      return res.status(404).json({ error: 'Uno o más cartones seleccionados no existen' });
    }
    // Solo se vende el rango del sorteo; las cartas de regalo nunca se compran.
    if (cartones.some((c) => c.grupo < sorteo.rango_desde || c.grupo > sorteo.rango_hasta || enRangoRegalo(sorteo, c.grupo))) {
      return res.status(400).json({ error: 'Uno o más cartones seleccionados no están a la venta' });
    }
    if (cartones.some((c) => c.estado !== 'disponible')) {
      return res.status(409).json({ error: 'Alguna de las cartas que elegiste ya fue tomada por otra persona. Elige otras.' });
    }
    const gruposTocados = [...new Set(cartones.map((c) => c.grupo))];
    const gPlaceholders = gruposTocados.map(() => '?').join(',');
    const totalEnGrupos = db
      .prepare(`SELECT COUNT(*) c FROM cartones WHERE sorteo_id = ? AND grupo IN (${gPlaceholders})`)
      .get(sorteo_id, ...gruposTocados).c;
    if (totalEnGrupos !== cartones.length) {
      return res.status(400).json({ error: 'Los cartones de un mismo combo deben comprarse juntos, como grupo completo' });
    }
  } else {
    const n = parseInt(cantidad, 10);
    if (!n || n < 1) return res.status(400).json({ error: 'Indica cuántos combos deseas al azar' });
    const disponibles = db
      .prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND estado = 'disponible' AND grupo BETWEEN ? AND ?`)
      .all(sorteo_id, sorteo.rango_desde, sorteo.rango_hasta)
      .filter((c) => !enRangoRegalo(sorteo, c.grupo));
    const totalPorGrupo = db.prepare(`SELECT grupo, COUNT(*) c FROM cartones WHERE sorteo_id = ? GROUP BY grupo`).all(sorteo_id);
    const totalMap = new Map(totalPorGrupo.map((r) => [r.grupo, r.c]));
    const porGrupo = new Map();
    disponibles.forEach((c) => {
      if (!porGrupo.has(c.grupo)) porGrupo.set(c.grupo, []);
      porGrupo.get(c.grupo).push(c);
    });
    const gruposCompletos = [...porGrupo.values()].filter((cards) => cards.length === totalMap.get(cards[0].grupo));
    if (gruposCompletos.length < n) {
      return res.status(409).json({ error: `Solo quedan ${gruposCompletos.length} combo(s) disponibles` });
    }
    cartones = shuffle(gruposCompletos).slice(0, n).flat();
  }

  const montoNuevo = +(sorteo.costo * new Set(cartones.map((c) => c.grupo)).size).toFixed(2);

  // Si el jugador ya tiene una compra pendiente de pago en este sorteo (sin comprobante y todavía vigente), las
  // cartas nuevas se SUMAN a esa misma compra: una sola orden, un solo total y un solo tiempo para pagar.
  let ventaId = null;
  let sumada = false;
  let monto = montoNuevo;
  let todosIds = cartones.map((c) => c.id);
  let previosIds = [];
  let montoPrevio = 0;
  const tx = db.transaction(() => {
    const abierta = ordenAbierta(req.user.id, sorteo.id);
    if (abierta) {
      sumada = true;
      previosIds = abierta.ids;
      montoPrevio = abierta.venta.monto;
      ventaId = abierta.venta.id;
      todosIds = [...abierta.ids, ...todosIds];
      const grupos = new Set(db.prepare(`SELECT grupo FROM cartones WHERE id IN (${todosIds.map(() => '?').join(',')})`).all(...todosIds).map((r) => r.grupo));
      monto = +(sorteo.costo * grupos.size).toFixed(2);
      db.prepare('UPDATE ventas SET cartones_ids = ?, monto = ?, sumada = 1 WHERE id = ?').run(JSON.stringify(todosIds), monto, ventaId);
      // El tiempo para pagar se reinicia para toda la orden: ahora hay que pagar un total mayor.
      db.prepare(`UPDATE cartones SET reservado_en = datetime('now') WHERE id IN (${abierta.ids.map(() => '?').join(',')})`).run(...abierta.ids);
    } else {
      const numTx = `TX-${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`;
      const infoVenta = db.prepare(
        `INSERT INTO ventas (numero_transaccion, sorteo_id, cartones_ids, jugador_id, monto, estatus)
         VALUES (?, ?, ?, ?, ?, 'completado')`
      ).run(numTx, sorteo_id, JSON.stringify(todosIds), req.user.id, monto);
      ventaId = Number(infoVenta.lastInsertRowid);
    }
    // `reservado_en` marca el instante exacto del apartado -- lo usa liberarPendientes.js para saber cuánto
    // tiempo lleva esperando. venta_id: es lo que permite vencer (y liberar) la reserva si no llega el pago a tiempo.
    const marcarVendido = db.prepare(`UPDATE cartones SET estado = 'vendido', owner_id = ?, reservado_en = datetime('now'), venta_id = ? WHERE id = ?`);
    cartones.forEach((c) => marcarVendido.run(req.user.id, ventaId, c.id));
  });
  tx();
  // Cartas (grupos) de lo que ya tenía en la orden y de lo que acaba de apartar, para mostrarle la orden actualizada.
  const gruposDe = (ids) => (ids.length
    ? [...new Set(db.prepare(`SELECT grupo FROM cartones WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((r) => r.grupo))].sort((a, b) => a - b)
    : []);
  const cartasPrevias = gruposDe(previosIds);
  const cartasNuevas = gruposDe(cartones.map((c) => c.id));
  const numerosOrden = sumada
    ? db.prepare(`SELECT numero FROM cartones WHERE id IN (${todosIds.map(() => '?').join(',')})`).all(...todosIds).map((r) => r.numero)
    : cartones.map((c) => c.numero);

  const io = req.app.get('io');
  io.to(`sorteo-${sorteo_id}`).emit('cartones-vendidos', {
    sorteoId: Number(sorteo_id),
    jugador: req.user.nombre || 'N/A',
    numeros: cartones.map((c) => c.numero).sort((a, b) => a - b),
    monto: montoNuevo,
  });
  io.to(`sorteo-${sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(sorteo_id) });
  // Además de avisar a quien ya está viendo este sorteo, se avisa a todos los que
  // tengan la lista de sorteos abierta (afecta el Premio Acumulado mostrado ahí).
  io.emit('sorteos-cambio', {});
  registrarLog({ user: { id: null, username: req.user.nombre || 'Jugador' } }, 'ventas', sumada ? 'Un jugador sumó cartas a su compra pendiente' : 'Un jugador apartó cartas', `${req.user.nombre || 'N/A'} — Sorteo #${sorteo_id}: ${cartones.map((c) => c.grupo).filter((g, i, a) => a.indexOf(g) === i).sort((a, b) => a - b).join(', ')} (Bs ${montoNuevo}${sumada ? `; total de la compra Bs ${monto}` : ''}, pendientes de pago)`);

  const minutos = minutosParaPagar(sorteo.id);
  res.json({
    ok: true,
    ventaId,
    sumada,
    cartasPrevias,
    cartasNuevas,
    montoPrevio,
    montoNuevo,
    minutos,
    venceEn: new Date(Date.now() + minutos * 60 * 1000).toISOString(),
    cartonesIds: todosIds,
    cartonesNumeros: numerosOrden.sort((a, b) => a - b),
    monto,
  });
});

// ---------- APARTAR CARTAS A UN JUGADOR (admin) ----------
// El admin aparta a nombre de un jugador ya registrado las cartas que éste le
// pidió (por WhatsApp, en persona...). Queda igual que una compra hecha por el
// propio jugador: estado 'vendido' (apartado, sin pago) + fila en `ventas`, y
// el pago se confirma después en "Verificación de Ventas". A diferencia de
// /comprar, no exige `ventas_habilitadas` (es el admin quien decide).
// Body: { sorteo_id, (jugador_id | nombre [, whatsapp]), numeros: [...], pagado } — "números de carta": el
// `grupo` en venta por combo y el `numero` en venta individual (lo que el admin
// ve en el tablero). Todo o nada: si alguna no está libre, no se aparta ninguna.
// Acepta JSON o multipart (con un comprobante opcional: el "capture" del pago + los últimos 4 dígitos de la referencia).
function adjuntoOpcional(req, res, next) {
  subirComprobante.single('comprobante')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    const b = req.body || {};
    if (typeof b.numeros === 'string') b.numeros = b.numeros.split(/[\s,;]+/).filter(Boolean);
    ['pagado', 'parcial'].forEach((k) => { if (typeof b[k] === 'string') b[k] = b[k] === 'true' || b[k] === '1'; });
    next();
  });
}
router.post('/apartar', requireAuth, requireAdmin, adjuntoOpcional, async (req, res) => {
  const { sorteo_id, jugador_id } = req.body;
  // Referencia opcional (últimos 4 dígitos del pago móvil); si se escribe, debe ser válida.
  const referencia = String(req.body.referencia || '').replace(/\s/g, '');
  if (referencia && !/^\d{4}$/.test(referencia)) return res.status(400).json({ error: 'La referencia son los últimos 4 dígitos del pago (solo números).' });
  // pagado = true: el admin la asigna ya cobrada (queda 'pagado' sin pasar por pendiente).
  const pagado = !!req.body.pagado;
  // parcial = true (campo único del admin: "María 5, 9, 12"): se asigna lo que esté
  // libre y se informa de lo demás, en vez de rechazar todo por una carta ocupada.
  // Con pagado, además, las cartas que ya eran de ESTA misma persona y seguían
  // pendientes se confirman como pagadas (nunca se toca la carta de otra persona).
  const parcial = !!req.body.parcial;
  let numeros = [...new Set((Array.isArray(req.body.numeros) ? req.body.numeros : []).map((n) => parseInt(n, 10)).filter((n) => Number.isInteger(n)))];
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteo_id);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  if (sorteo.estatus !== 'activo') return res.status(400).json({ error: 'Solo se pueden apartar cartas en un sorteo activo que aún no empezó' });
  // La persona se indica por su id (ya registrada) o escribiendo solo el NOMBRE:
  // si ya existe uno igual (sin importar acentos ni mayúsculas) se reutiliza, y
  // si no, se registra recién cuando la asignación se confirma (más abajo), para
  // no dejar nombres sueltos si la asignación falla.
  const nombreEscrito = String(req.body.nombre || '').trim();
  const whatsappEscrito = String(req.body.whatsapp || '').trim();
  if (whatsappEscrito && !/^\d{10,15}$/.test(whatsappEscrito)) return res.status(400).json({ error: "El WhatsApp debe tener entre 10 y 15 dígitos, solo números (con el código del país si no es de Venezuela)" });
  let jugador = null;
  if (jugador_id) {
    jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(jugador_id);
    if (!jugador) return res.status(404).json({ error: 'Jugador no encontrado' });
  } else if (nombreEscrito) {
    jugador = elegirPorNombre(buscarPorNombre(nombreEscrito).exactos, sorteo.id);
  } else {
    return res.status(400).json({ error: 'Escribe el nombre de la persona' });
  }
  const columna = sorteo.tipo_venta > 1 ? 'grupo' : 'numero';
  // Sin números pero con "cantidad": se eligen al azar cartas libres (fuera del rango de regalo).
  const cantidad = Math.max(0, parseInt(req.body.cantidad, 10) || 0);
  if (!numeros.length && cantidad > 0) {
    const libresPorClave = new Map();
    db.prepare(`SELECT ${columna} AS k, grupo, estado FROM cartones WHERE sorteo_id = ?`).all(sorteo_id).forEach((c) => {
      libresPorClave.set(c.k, (libresPorClave.get(c.k) ?? !enRangoRegalo(sorteo, c.grupo)) && c.estado === 'disponible');
    });
    const libres = [...libresPorClave.entries()].filter(([, ok]) => ok).map(([k]) => k);
    if (libres.length < cantidad) return res.status(409).json({ error: `Solo quedan ${libres.length} carta(s) libre(s) para asignar` });
    numeros = shuffle(libres).slice(0, cantidad).sort((a, b) => a - b);
  }
  if (!numeros.length) return res.status(400).json({ error: 'Indica al menos un número de carta (o cuántas asignar al azar)' });

  const placeholders = numeros.map(() => '?').join(',');
  const cartones = db
    .prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND ${columna} IN (${placeholders})`)
    .all(sorteo_id, ...numeros);
  const existentes = new Set(cartones.map((c) => c[columna]));
  const noExisten = numeros.filter((n) => !existentes.has(n));
  if (noExisten.length && !parcial) return res.status(404).json({ error: `No existe(n) la(s) carta(s): ${noExisten.join(', ')}` });
  // Las cartas del rango de regalo no se asignan normalmente: solo salen como regalo (🎁 Regalar o automático).
  const reservadas = [...new Set(cartones.filter((c) => enRangoRegalo(sorteo, c.grupo) && c.estado === 'disponible').map((c) => c[columna]))].sort((a, b) => a - b);
  if (reservadas.length && !parcial) return res.status(409).json({ error: `Las cartas ${reservadas.join(', ')} están reservadas para regalo. Usa 🎁 Regalar para entregarlas.`, reservadas });
  const ocupadasRows = cartones.filter((c) => c.estado !== 'disponible');
  const ocupadas = [...new Set(ocupadasRows.map((c) => c[columna]))].sort((a, b) => a - b);
  if (ocupadas.length && !parcial) return res.status(409).json({ error: `Ya no está(n) disponible(s): ${ocupadas.join(', ')}. No se apartó ninguna.`, ocupadas });

  const aAsignar = cartones.filter((c) => c.estado === 'disponible' && !enRangoRegalo(sorteo, c.grupo));
  // Solo con pagado: las que ya eran de esta misma persona y estaban pendientes.
  const suyasPendientes = parcial && pagado && jugador
    ? ocupadasRows.filter((c) => c.owner_id === jugador.id && c.estado === 'vendido')
    : [];
  const clavesSuyas = new Set(suyasPendientes.map((c) => c[columna]));
  const ocupadasDeOtros = ocupadas.filter((n) => !clavesSuyas.has(n));
  if (!aAsignar.length && !suyasPendientes.length) {
    return res.status(409).json({
      error: ocupadasDeOtros.length
        ? `No se asignó nada: ${ocupadasDeOtros.join(', ')} ya está(n) ocupada(s) por otra persona o ya asignada(s)`
        : reservadas.length
          ? `No se asignó nada: ${reservadas.join(', ')} está(n) reservada(s) para regalo (usa 🎁 Regalar)`
          : `No se asignó nada: no existe(n) ${noExisten.join(', ')}`,
      ocupadas: ocupadasDeOtros,
      noExisten,
    });
  }

  const monto = +(sorteo.costo * new Set(aAsignar.map((c) => c.grupo)).size).toFixed(2);
  let jugadorCreado = false;
  let ventaId = null;
  const tx = db.transaction(() => {
    if (!jugador) {
      const info = db.prepare('INSERT INTO jugadores (nombre, whatsapp) VALUES (?, ?)').run(nombreEscrito, whatsappEscrito);
      jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(info.lastInsertRowid);
      jugadorCreado = true;
    } else if (whatsappEscrito && !jugador.whatsapp) {
      // Si la persona ya existía sin teléfono y ahora lo anotan, se guarda.
      db.prepare('UPDATE jugadores SET whatsapp = ? WHERE id = ?').run(whatsappEscrito, jugador.id);
      jugador.whatsapp = whatsappEscrito;
    }
    if (aAsignar.length) {
      const marcarVendido = db.prepare(`UPDATE cartones SET estado = '${pagado ? 'pagado' : 'vendido'}', owner_id = ?, reservado_en = ${pagado ? 'NULL' : "datetime('now')"}, marcados = '[]' WHERE id = ?`);
      const limpiarDelegados = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
      const limpiarReclamos = db.prepare(`DELETE FROM reclamos WHERE carton_id = ? AND estado != 'valido'`);
      aAsignar.forEach((c) => {
        limpiarDelegados.run(c.id);
        limpiarReclamos.run(c.id);
        marcarVendido.run(jugador.id, c.id);
      });
      const numTx = `TX-${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`;
      ventaId = Number(db.prepare(
        `INSERT INTO ventas (numero_transaccion, sorteo_id, cartones_ids, jugador_id, monto, estatus)
         VALUES (?, ?, ?, ?, ?, 'completado')`
      ).run(numTx, sorteo_id, JSON.stringify(aAsignar.map((c) => c.id)), jugador.id, monto).lastInsertRowid);
    }
    const confirmarPago = db.prepare("UPDATE cartones SET estado = 'pagado', reservado_en = NULL WHERE id = ?");
    suyasPendientes.forEach((c) => confirmarPago.run(c.id));
  });
  tx();

  // Comprobante / referencia opcionales: quedan en la compra. Con "pagado" la compra queda verificada (el archivo se
  // borra a las 24 h como todos); pendiente + comprobante aparece en "Compras por verificar" y ya no vence sola.
  let comprobante = null;
  let comprobanteError = '';
  if (ventaId && (req.file || referencia)) {
    try {
      if (req.file) comprobante = await guardarComprobante(req.file.buffer, req.file.mimetype, req.file.originalname);
      const hashAdmin = req.file ? huellaComprobante(req.file.buffer) : null;
      db.transaction(() => {
        db.prepare("UPDATE ventas SET comprobante = ?, referencia = ?, comprobante_hash = ?, comprobante_en = CASE WHEN ? IS NULL THEN NULL ELSE datetime('now') END WHERE id = ?").run(comprobante, referencia || null, hashAdmin, comprobante, ventaId);
        if (comprobante && pagado) db.prepare("UPDATE ventas SET resolucion = 'verificada', aviso_visto = 1, resuelta_en = datetime('now') WHERE id = ?").run(ventaId);
        if (comprobante && !pagado) db.prepare(`UPDATE cartones SET reservado_en = NULL WHERE id IN (${aAsignar.map(() => '?').join(',')}) AND estado = 'vendido' AND owner_id = ?`).run(...aAsignar.map((c) => c.id), jugador.id);
      })();
    } catch (e) {
      console.error('[ventas] no se pudo guardar el comprobante del admin:', e);
      comprobanteError = 'Las cartas se asignaron, pero no se pudo guardar el comprobante.';
    }
  } else if (req.file) {
    comprobanteError = 'No se asignó ninguna carta nueva, así que el comprobante no se guardó.';
  }
  const apartadas = [...new Set(aAsignar.map((c) => c[columna]))].sort((a, b) => a - b);
  const pagadasPrevias = [...clavesSuyas].sort((a, b) => a - b);
  // Regalo automático: si quedaron cartas pagadas, puede haber completado "N pagadas".
  const regalosAutomaticos = (pagado && sorteo.regalo_activo) ? evaluarRegalosAutomaticos(sorteo, jugador.id) : [];
  if (regalosAutomaticos.length) registrarLog(req, 'cartones', 'Regalo automático', `${jugador.nombre}: carta(s) ${regalosAutomaticos.join(', ')} (Sorteo #${sorteo_id})`);
  registrarLog(req, 'ventas', 'Asignó cartas a un jugador', `${jugador.nombre} — Sorteo #${sorteo_id}: ${apartadas.join(', ')}${pagadasPrevias.length ? ` (+ pagó ${pagadasPrevias.join(', ')})` : ''} (Bs ${monto}${pagado ? ', pagadas' : ', pendientes de pago'})`);
  const io = req.app.get('io');
  // Si el admin pagó cartas que esta persona ya tenía apartadas, su compra queda verificada y se le avisa.
  if (suyasPendientes.length) resolverComprasVerificadas(io, jugador.id, sorteo_id, suyasPendientes.map((c) => c.id));
  io.to(`sorteo-${sorteo_id}`).emit('cartones-vendidos', {
    sorteoId: Number(sorteo_id),
    jugador: jugador.nombre || 'N/A',
    numeros: aAsignar.map((c) => c.numero).sort((a, b) => a - b),
    monto,
  });
  io.to(`sorteo-${sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(sorteo_id) });
  io.emit('sorteos-cambio', {});
  if (comprobante && !pagado) io.emit('compra-por-verificar', { ventaId, sorteoId: Number(sorteo_id), jugador: jugador.nombre || 'Jugador', cartas: apartadas, monto, referencia });
  res.json({
    ok: true,
    comprobante: !!comprobante,
    comprobanteError,
    jugador: { id: jugador.id, nombre: jugador.nombre, whatsapp: jugador.whatsapp },
    apartadas,
    pagadasPrevias,
    ocupadas: ocupadasDeOtros,
    reservadas,
    noExisten,
    regalosAutomaticos,
    monto,
    pagado,
    jugadorCreado,
  });
});

// ---------- REGALAR CARTA(S) (admin, manual) ----------
// Body: { sorteo_id, (jugador_id | nombre), numeros?: [...], cantidad? }.
// Sin números toma las siguientes cartas libres del RANGO DE REGALO del sorteo
// (cantidad, 1 por defecto); con números regala esas cartas (si están libres).
// Quedan pagadas, sin costo, y no cuentan como venta.
router.post('/regalar', requireAuth, requireAdmin, (req, res) => {
  const { sorteo_id, jugador_id } = req.body;
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteo_id);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  if (!sorteo.regalo_activo) return res.status(400).json({ error: 'Este sorteo no tiene cartas de regalo activadas' });
  if (sorteo.estatus !== 'activo') return res.status(400).json({ error: 'Solo se pueden regalar cartas en un sorteo activo que aún no empezó' });
  const nombreEscrito = String(req.body.nombre || '').trim();
  let jugador = null;
  if (jugador_id) {
    jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(jugador_id);
    if (!jugador) return res.status(404).json({ error: 'Jugador no encontrado' });
  } else if (nombreEscrito) {
    jugador = elegirPorNombre(buscarPorNombre(nombreEscrito).exactos, sorteo.id);
  } else {
    return res.status(400).json({ error: 'Escribe el nombre de la persona' });
  }

  const numeros = [...new Set((Array.isArray(req.body.numeros) ? req.body.numeros : []).map((n) => parseInt(n, 10)).filter((n) => Number.isInteger(n)))];
  let cartas;
  if (numeros.length) {
    const columna = sorteo.tipo_venta > 1 ? 'grupo' : 'numero';
    const placeholders = numeros.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND ${columna} IN (${placeholders})`).all(sorteo_id, ...numeros);
    const existentes = new Set(rows.map((c) => c[columna]));
    const noExisten = numeros.filter((n) => !existentes.has(n));
    if (noExisten.length) return res.status(404).json({ error: `No existe(n) la(s) carta(s): ${noExisten.join(', ')}` });
    const ocupadas = [...new Set(rows.filter((c) => c.estado !== 'disponible').map((c) => c[columna]))].sort((a, b) => a - b);
    if (ocupadas.length) return res.status(409).json({ error: `Ya no está(n) disponible(s): ${ocupadas.join(', ')}. No se regaló ninguna.`, ocupadas });
    cartas = [...new Set(rows.map((c) => c.grupo))].sort((a, b) => a - b);
  } else {
    const cantidad = Math.max(1, parseInt(req.body.cantidad, 10) || 1);
    const libres = cartasRegaloLibres(sorteo);
    if (!libres.length) return res.status(409).json({ error: 'Ya no quedan cartas libres en el rango de regalo' });
    if (libres.length < cantidad) return res.status(409).json({ error: `Solo quedan ${libres.length} carta(s) libre(s) en el rango de regalo` });
    cartas = libres.slice(0, cantidad);
  }

  let jugadorCreado = false;
  const tx = db.transaction(() => {
    if (!jugador) {
      const info = db.prepare("INSERT INTO jugadores (nombre, whatsapp) VALUES (?, '')").run(nombreEscrito);
      jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(info.lastInsertRowid);
      jugadorCreado = true;
    }
    entregarRegalo(sorteo, jugador.id, cartas, 2);
  });
  tx();

  registrarLog(req, 'cartones', 'Regaló carta(s)', `${cartas.join(', ')} a ${jugador.nombre} (Sorteo #${sorteo_id})`);
  const io = req.app.get('io');
  io.to(`sorteo-${sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(sorteo_id) });
  io.emit('sorteos-cambio', {});
  res.json({ ok: true, jugador: { id: jugador.id, nombre: jugador.nombre }, regaladas: cartas, jugadorCreado });
});

// ---------- PAGO MÓVIL CON COMPROBANTE ----------
// Compras del jugador que siguen apartadas (cartones 'vendido' de esa compra), con
// los segundos que le quedan para adjuntar el comprobante o si ya está en revisión.
function ventaPendiente(v) {
  const ids = JSON.parse(v.cartones_ids || '[]');
  if (!ids.length) return null;
  const rows = db.prepare(`SELECT id, numero, grupo, estado, reservado_en, CAST((julianday('now') - julianday(reservado_en)) * 86400 AS INTEGER) AS seg FROM cartones WHERE id IN (${ids.map(() => '?').join(',')}) AND estado = 'vendido' AND owner_id = ?`).all(...ids, v.jugador_id);
  if (!rows.length) return null;
  const minutos = minutosParaPagar(v.sorteo_id);
  const segRestantes = v.comprobante ? null : Math.max(0, minutos * 60 - (rows[0].seg || 0));
  return {
    id: v.id, sorteoId: v.sorteo_id, monto: v.monto, comprobante: v.comprobante || null, enRevision: !!v.comprobante,
    segRestantes, cartas: [...new Set(rows.map((c) => c.grupo ?? c.numero))].sort((a, b) => a - b),
  };
}

router.get('/mis-pendientes', requireAuth, (req, res) => {
  const ventas = db.prepare("SELECT * FROM ventas WHERE jugador_id = ? AND estatus = 'completado' ORDER BY id DESC LIMIT 20").all(req.user.id);
  res.json({ pendientes: ventas.map(ventaPendiente).filter(Boolean) });
});

// El jugador adjunta el comprobante: las cartas quedan a su nombre "en revisión" (ya no vencen).
// Nota: por ahora el flujo del jugador no pasa por aquí (paga y avisa por el grupo de
// WhatsApp; el admin confirma desde "Verificación de Ventas"); esto queda listo para
// cuando se reactive pedirle captura + referencia dentro de la app.
router.post('/:id/comprobante', requireAuth, (req, res) => {
  subirComprobante.single('comprobante')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Adjunta la foto o captura del comprobante de pago' });
    // La referencia ya NO se pide al jugador (basta el capture del pago). Si llega una válida (app vieja en caché), se guarda.
    const refTexto = String((req.body && req.body.referencia) || '').replace(/\s/g, '');
    const referencia = /^\d{4}$/.test(refTexto) ? refTexto : null;
    const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(req.params.id);
    if (!venta || venta.jugador_id !== req.user.id) return res.status(404).json({ error: 'Compra no encontrada' });
    if (venta.estatus !== 'completado') return res.status(410).json({ error: 'Esta compra venció o fue cancelada. Las cartas ya se liberaron: vuelve a apartarlas.' });
    const pendiente = ventaPendiente(venta);
    if (!pendiente) {
      // Si el admin ya puso estas cartas como pagadas, no es que vencieran: la compra ya está verificada.
      const idsVenta = JSON.parse(venta.cartones_ids || '[]');
      const yaPagadas = idsVenta.length
        ? db.prepare(`SELECT COUNT(*) c FROM cartones WHERE id IN (${idsVenta.map(() => '?').join(',')}) AND estado = 'pagado' AND owner_id = ?`).get(...idsVenta, req.user.id).c
        : 0;
      if (yaPagadas) return res.status(409).json({ error: '¡Tu compra ya fue verificada! Tus cartas están pagadas: no necesitas enviar el comprobante.' });
      return res.status(410).json({ error: 'Tu reserva venció y las cartas se liberaron. Vuelve a apartarlas.' });
    }
    try {
      const ids = JSON.parse(venta.cartones_ids);
      const enIds = ids.map(() => '?').join(',');
      // Subir la foto tarda (celular con datos lentos, R2): si el reloj de pago vence MIENTRAS se sube, el liberador
      // automático soltaba las cartas y otra persona las compraba, aunque este jugador ya hubiera mandado su pago.
      // Por eso, al empezar a recibir el comprobante se reinicia el reloj de las que aún lo tienen corriendo.
      db.prepare(`UPDATE cartones SET reservado_en = datetime('now') WHERE id IN (${enIds}) AND estado = 'vendido' AND owner_id = ? AND reservado_en IS NOT NULL`).run(...ids, req.user.id);
      const url = await guardarComprobante(req.file.buffer, req.file.mimetype, req.file.originalname);
      const hash = huellaComprobante(req.file.buffer);
      db.transaction(() => {
        // Si aun así las cartas ya no son de este jugador, no se guarda un comprobante de una compra que ya no existe.
        const aun = db.prepare(`SELECT COUNT(*) c FROM cartones WHERE id IN (${enIds}) AND estado = 'vendido' AND owner_id = ?`).get(...ids, req.user.id).c;
        if (!aun) throw Object.assign(new Error('liberadas'), { liberadas: true });
        db.prepare("UPDATE ventas SET comprobante = ?, referencia = ?, comprobante_hash = ?, comprobante_en = datetime('now') WHERE id = ?").run(url, referencia, hash, venta.id);
        // reservado_en = NULL: con comprobante las cartas ya no vencen solas; solo el admin las libera o las verifica.
        db.prepare(`UPDATE cartones SET reservado_en = NULL WHERE id IN (${enIds}) AND estado = 'vendido' AND owner_id = ?`).run(...ids, req.user.id);
      })();
      const io = req.app.get('io');
      analizarEnSegundoPlano({ ventaId: venta.id, buffer: req.file.buffer, mimetype: req.file.mimetype, montoEsperado: venta.monto, io });
      const igual = compraConMismaImagen(hash, venta.id);
      io.emit('compra-por-verificar', { ventaId: venta.id, sorteoId: venta.sorteo_id, jugador: req.user.nombre || 'Jugador', cartas: pendiente.cartas, monto: venta.monto, referencia, imagenRepetida: !!igual });
      io.to(`sorteo-${venta.sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(venta.sorteo_id) });
      registrarLog({ user: { id: null, username: req.user.nombre || 'Jugador' } }, 'ventas', igual ? '⚠️ Envió un comprobante con una imagen ya usada' : 'Envió un comprobante de pago', `${req.user.nombre || 'N/A'} — carta(s) ${pendiente.cartas.join(', ')} (Sorteo #${venta.sorteo_id})${igual ? ` — misma imagen que la compra #${igual.id}${igual.resolucion === 'rechazada' ? ' (RECHAZADA)' : ''} de ${igual.jugador || 'N/A'} (Sorteo #${igual.sorteo_id})` : ''}`);
      res.json({ ok: true, comprobante: url });
    } catch (e) {
      if (e.liberadas) return res.status(410).json({ error: 'Tu reserva venció mientras se subía el comprobante y las cartas se liberaron. Vuelve a apartarlas.' });
      console.error('[ventas] no se pudo guardar el comprobante:', e);
      res.status(500).json({ error: 'No se pudo guardar el comprobante. Inténtalo de nuevo.' });
    }
  });
});

// Avisos de resultado de una compra (pago verificado, comprobante rechazado o tiempo vencido) que el
// jugador todavía no vio: se guardan para que le lleguen aunque no estuviera conectado en ese momento.
// El celular avisa cuando NO logra subir el comprobante (se corta la conexión, falla el archivo...): queda en el
// Registro de Actividad para poder ver el motivo y ayudar a esa persona.
router.post('/:id/falla-comprobante', requireAuth, (req, res) => {
  const motivo = String((req.body && req.body.motivo) || '').replace(/\s+/g, ' ').slice(0, 200);
  const ua = String(req.get('user-agent') || '').slice(0, 120);
  try {
    registrarLog({ user: { id: null, username: req.user.nombre || 'Jugador' } }, 'ventas', '⚠️ Falló la subida de un comprobante', `${req.user.nombre || 'N/A'} — compra #${Number(req.params.id) || 0}: ${motivo} (${ua})`);
  } catch (e) { /* solo informativo */ }
  res.json({ ok: true });
});

router.get('/mis-avisos', requireAuth, (req, res) => {
  const ventas = db
    .prepare("SELECT * FROM ventas WHERE jugador_id = ? AND aviso_visto = 0 AND resolucion IS NOT NULL AND resuelta_en >= datetime('now', '-2 days') ORDER BY id ASC")
    .all(req.user.id);
  res.json({
    avisos: ventas.map((v) => {
      const ids = JSON.parse(v.cartones_ids || '[]');
      const filas = ids.length ? db.prepare(`SELECT numero, grupo FROM cartones WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids) : [];
      return {
        id: v.id, resolucion: v.resolucion, motivo: v.resolucion_motivo || '', monto: v.monto,
        cartas: [...new Set(filas.map((c) => c.grupo ?? c.numero))].sort((a, b) => a - b),
      };
    }),
  });
});
router.post('/:id/aviso-visto', requireAuth, (req, res) => {
  db.prepare('UPDATE ventas SET aviso_visto = 1 WHERE id = ? AND jugador_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// El jugador se arrepiente: cancela su compra mientras NO haya enviado el comprobante.
// Las cartas vuelven a estar disponibles y la compra queda 'cancelada' (no cuenta como venta).
// Con el comprobante ya enviado, la decisión es del admin (verificar o rechazar).
router.post('/:id/cancelar', requireAuth, (req, res) => {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(req.params.id);
  if (!venta || venta.jugador_id !== req.user.id) return res.status(404).json({ error: 'Compra no encontrada' });
  if (venta.estatus !== 'completado') return res.status(410).json({ error: 'Esta compra ya estaba cancelada o venció: las cartas ya se liberaron.' });
  if (venta.comprobante) return res.status(409).json({ error: 'Ya enviaste el comprobante de pago: esta compra la resuelve el administrador. Escríbele por el grupo si quieres cancelarla.' });
  const ids = JSON.parse(venta.cartones_ids || '[]');
  const liberables = db.prepare(`SELECT * FROM cartones WHERE id IN (${ids.map(() => '?').join(',')}) AND estado = 'vendido' AND owner_id = ?`).all(...ids, req.user.id);
  if (!liberables.length) return res.status(410).json({ error: 'Estas cartas ya no están apartadas a tu nombre.' });
  db.transaction(() => {
    const lib = db.prepare("UPDATE cartones SET estado = 'disponible', owner_id = NULL, es_regalo = 0, reservado_en = NULL, venta_id = NULL, marcados = '[]' WHERE id = ?");
    const delegados = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
    const reclamos = db.prepare("DELETE FROM reclamos WHERE carton_id = ? AND estado != 'valido'");
    liberables.forEach((c) => { delegados.run(c.id); reclamos.run(c.id); lib.run(c.id); });
    db.prepare("UPDATE ventas SET estatus = 'cancelado' WHERE id = ?").run(venta.id);
  })();
  const cartas = [...new Set(liberables.map((c) => c.grupo ?? c.numero))].sort((a, b) => a - b);
  registrarLog({ user: { id: null, username: req.user.nombre || 'Jugador' } }, 'ventas', 'Un jugador canceló su compra', `${req.user.nombre || 'N/A'} — carta(s) #${cartas.join(', #')} (Sorteo #${venta.sorteo_id})`);
  const io = req.app.get('io');
  io.to(`sorteo-${venta.sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(venta.sorteo_id) });
  io.emit('sorteos-cambio', {});
  res.json({ ok: true, cartas });
});

// Admin: compras con comprobante esperando verificación.
router.get('/por-verificar', requireAuth, requireAdmin, (req, res) => {
  const ventas = db
    .prepare(`SELECT v.*, j.nombre AS jugador_nombre, j.whatsapp AS jugador_whatsapp FROM ventas v LEFT JOIN jugadores j ON j.id = v.jugador_id
       WHERE v.estatus = 'completado' AND v.comprobante IS NOT NULL ORDER BY v.comprobante_en ASC`)
    .all();
  const lista = ventas
    .map((v) => {
      const p = ventaPendiente(v);
      if (!p) return null;
      // ¿otra compra (no cancelada) del mismo sorteo ya usó esta misma referencia? Puede ser un comprobante reutilizado.
      const repetida = v.referencia
        ? db.prepare("SELECT COUNT(*) c FROM ventas WHERE sorteo_id = ? AND referencia = ? AND id != ? AND estatus != 'cancelado'").get(v.sorteo_id, v.referencia, v.id).c > 0
        : false;
      const igual = compraConMismaImagen(v.comprobante_hash, v.id);
      return {
        ...p, cantidad: p.cartas.length, precio: p.cartas.length ? +(v.monto / p.cartas.length).toFixed(2) : v.monto, sumada: !!v.sumada,
        jugador: v.jugador_nombre || 'N/A', whatsapp: v.jugador_whatsapp || '', enviadoEn: v.comprobante_en, referencia: v.referencia || '', referenciaRepetida: repetida,
        // Misma IMAGEN (huella idéntica) ya usada en otra compra no cancelada: probable comprobante reutilizado.
        imagenRepetida: igual ? { ventaId: igual.id, sorteoId: igual.sorteo_id, jugador: igual.jugador || 'N/A', fecha: igual.comprobante_en, verificada: igual.resolucion === 'verificada', rechazada: igual.resolucion === 'rechazada' } : null,
        analisisIa: leerAnalisis(v.comprobante_ia),
      };
    })
    .filter(Boolean);
  res.json({ ventas: lista });
});

// Admin: comprobantes YA resueltos (verificados, rechazados, o con las cartas liberadas) cuyo archivo todavía existe
// (se borra 24 h después de resolverse). Sirve para volver a ver una captura sin esperar a que otra compra la repita.
router.get('/comprobantes-recientes', requireAuth, requireAdmin, (req, res) => {
  const ventas = db
    .prepare(`SELECT v.*, j.nombre AS jugador_nombre, j.whatsapp AS jugador_whatsapp FROM ventas v LEFT JOIN jugadores j ON j.id = v.jugador_id
       WHERE v.comprobante IS NOT NULL ORDER BY COALESCE(v.resuelta_en, v.comprobante_en) DESC, v.id DESC LIMIT 200`)
    .all();
  const lista = ventas
    .filter((v) => v.resolucion || !ventaPendiente(v)) // las que siguen esperando están en "por verificar"
    .map((v) => {
      const ids = JSON.parse(v.cartones_ids || '[]');
      const cartas = ids.length
        ? [...new Set(db.prepare(`SELECT COALESCE(grupo, numero) AS n FROM cartones WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((c) => c.n))].sort((a, b) => a - b)
        : [];
      const igual = compraConMismaImagen(v.comprobante_hash, v.id);
      return {
        id: v.id, sorteoId: v.sorteo_id, monto: v.monto, comprobante: v.comprobante, cartas,
        jugador: v.jugador_nombre || 'N/A', whatsapp: v.jugador_whatsapp || '', referencia: v.referencia || '',
        enviadoEn: v.comprobante_en, resolucion: v.resolucion || 'liberada', motivo: v.resolucion_motivo || '', resueltaEn: v.resuelta_en || null,
        imagenRepetida: igual ? { ventaId: igual.id, sorteoId: igual.sorteo_id, jugador: igual.jugador || 'N/A', rechazada: igual.resolucion === 'rechazada' } : null,
        analisisIa: leerAnalisis(v.comprobante_ia),
      };
    });
  res.json({ ventas: lista });
});

// Admin: verifica el pago de una compra -> sus cartas pasan a 'pagado'.
router.put('/:id/verificar', requireAuth, requireAdmin, (req, res) => {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(req.params.id);
  if (!venta) return res.status(404).json({ error: 'Compra no encontrada' });
  const ids = JSON.parse(venta.cartones_ids || '[]');
  const pagables = db.prepare(`SELECT * FROM cartones WHERE id IN (${ids.map(() => '?').join(',')}) AND estado = 'vendido' AND owner_id = ?`).all(...ids, venta.jugador_id);
  if (!pagables.length) return res.status(409).json({ error: 'Estas cartas ya no están pendientes de pago (ya se verificaron o se liberaron).' });
  db.transaction(() => {
    const stmt = db.prepare("UPDATE cartones SET estado = 'pagado', reservado_en = NULL WHERE id = ?");
    pagables.forEach((c) => stmt.run(c.id));
    db.prepare("UPDATE ventas SET resolucion = 'verificada', aviso_visto = 0, resuelta_en = datetime('now') WHERE id = ?").run(venta.id);
  })();
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(venta.sorteo_id);
  const cartas = [...new Set(pagables.map((c) => c.grupo ?? c.numero))].sort((a, b) => a - b);
  registrarLog(req, 'cartones', 'Verificó un pago (comprobante)', `carta(s) #${cartas.join(', #')} (Sorteo #${venta.sorteo_id})`);
  // Regalo automático: esa persona puede haber completado "N pagadas".
  let regalos = [];
  if (sorteo && sorteo.regalo_activo) regalos = evaluarRegalosAutomaticos(sorteo, venta.jugador_id);
  const io = req.app.get('io');
  io.to(`sorteo-${venta.sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(venta.sorteo_id) });
  io.emit('sorteos-cambio', {});
  io.emit('compra-resuelta', { ventaId: venta.id, jugadorId: venta.jugador_id, sorteoId: venta.sorteo_id, resultado: 'verificada', cartas });
  res.json({ ok: true, cartas, regalos });
});

// Admin: rechaza el comprobante -> las cartas se liberan y la compra se cancela.
router.put('/:id/rechazar', requireAuth, requireAdmin, (req, res) => {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(req.params.id);
  if (!venta) return res.status(404).json({ error: 'Compra no encontrada' });
  const ids = JSON.parse(venta.cartones_ids || '[]');
  const liberables = db.prepare(`SELECT * FROM cartones WHERE id IN (${ids.map(() => '?').join(',')}) AND estado = 'vendido' AND owner_id = ?`).all(...ids, venta.jugador_id);
  if (!liberables.length) return res.status(409).json({ error: 'Estas cartas ya no están pendientes de pago.' });
  const motivo = String(req.body.motivo || '').trim().slice(0, 200);
  db.transaction(() => {
    const lib = db.prepare("UPDATE cartones SET estado = 'disponible', owner_id = NULL, es_regalo = 0, reservado_en = NULL, venta_id = NULL, marcados = '[]' WHERE id = ?");
    const delegados = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
    const reclamos = db.prepare("DELETE FROM reclamos WHERE carton_id = ? AND estado != 'valido'");
    liberables.forEach((c) => { delegados.run(c.id); reclamos.run(c.id); lib.run(c.id); });
    db.prepare("UPDATE ventas SET estatus = 'cancelado', resolucion = 'rechazada', resolucion_motivo = ?, aviso_visto = 0, resuelta_en = datetime('now') WHERE id = ?").run(motivo || null, venta.id);
  })();
  const cartas = [...new Set(liberables.map((c) => c.grupo ?? c.numero))].sort((a, b) => a - b);
  registrarLog(req, 'cartones', 'Rechazó un comprobante de pago', `carta(s) #${cartas.join(', #')} (Sorteo #${venta.sorteo_id})${motivo ? ' — ' + motivo : ''}`);
  const io = req.app.get('io');
  io.to(`sorteo-${venta.sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(venta.sorteo_id) });
  io.emit('sorteos-cambio', {});
  io.emit('compra-resuelta', { ventaId: venta.id, jugadorId: venta.jugador_id, sorteoId: venta.sorteo_id, resultado: 'rechazada', cartas, motivo });
  res.json({ ok: true, cartas });
});

// ---------- KPIs ADMIN ----------
router.get('/kpis', requireAuth, requireAdmin, (req, res) => {
  const ventasMes = db
    .prepare(`SELECT COALESCE(SUM(monto),0) s FROM ventas WHERE estatus='completado' AND strftime('%Y-%m', fecha) = strftime('%Y-%m','now')`)
    .get().s;
  const sorteosMes = db.prepare(`SELECT id, porcentaje_ganancia FROM sorteos`).all();
  let gananciaMes = 0;
  const ventasPorSorteoMes = db
    .prepare(`SELECT sorteo_id, SUM(monto) monto FROM ventas WHERE estatus='completado' AND strftime('%Y-%m', fecha) = strftime('%Y-%m','now') GROUP BY sorteo_id`)
    .all();
  ventasPorSorteoMes.forEach((v) => {
    const s = sorteosMes.find((s) => s.id === v.sorteo_id);
    if (s) gananciaMes += v.monto * (s.porcentaje_ganancia / 100);
  });
  const historicoRecaudado = db.prepare(`SELECT COALESCE(SUM(monto),0) s FROM ventas WHERE estatus='completado'`).get().s;
  res.json({
    ventasMes,
    gananciaMes: +gananciaMes.toFixed(2),
    historicoRecaudado,
  });
});

router.get('/historial', requireAuth, requireAdmin, (req, res) => {
  const rows = db
    .prepare(
      `SELECT v.id, v.numero_transaccion, v.sorteo_id, v.cartones_ids, v.jugador_id, j.nombre, j.whatsapp, v.monto, v.fecha, v.estatus
       FROM ventas v LEFT JOIN jugadores j ON j.id = v.jugador_id
       WHERE v.numero_transaccion NOT LIKE 'TX-REGALO-%' -- los regalos no son ventas
       ORDER BY v.fecha DESC LIMIT 500`
    )
    .all();
  res.json({ ventas: rows.map((v) => ({ ...v, cartones_ids: JSON.parse(v.cartones_ids) })) });
});

// ---------- PREMIOS ACTIVOS ----------
router.get('/premios-activos', requireAuth, (req, res) => {
  const rows = db.prepare(`SELECT * FROM sorteos WHERE estatus IN ('activo','en_juego') ORDER BY fecha_hora ASC`).all();
  const out = rows.map((s) => {
    const recaudado = db.prepare(`SELECT COALESCE(SUM(monto),0) s FROM ventas WHERE sorteo_id=? AND estatus='completado'`).get(s.id).s;
    const premioAcumulado = +(recaudado * (1 - s.porcentaje_ganancia / 100)).toFixed(2);
    return { ...s, premioAcumulado };
  });
  res.json({ sorteos: out });
});

// ---------- GANADORES ----------
router.get('/ganadores', requireAuth, requireAdmin, (req, res) => {
  const rows = db
    .prepare(
      `SELECT g.*, j.nombre, j.whatsapp, s.color, s.fecha_hora, g.jugado_por_nombre AS jugadoPorNombre
       FROM ganadores g
       LEFT JOIN jugadores j ON j.id = g.jugador_id LEFT JOIN sorteos s ON s.id = g.sorteo_id
       ORDER BY g.fecha DESC`
    )
    .all();
  res.json({ ganadores: rows });
});

router.put('/ganadores/:id/pagar', requireAuth, requireAdmin, (req, res) => {
  const ganador = db.prepare('SELECT patron, nombre, premio FROM ganadores WHERE id = ?').get(req.params.id);
  db.prepare('UPDATE ganadores SET pagado = 1 WHERE id = ?').run(req.params.id);
  registrarLog(req, 'ventas', 'Pagó un premio', ganador ? `${ganador.patron} — ${ganador.nombre || 'N/A'} (Bs ${ganador.premio})` : `Ganador #${req.params.id}`);
  res.json({ ok: true });
});

// ---------- REVERTIR UN GANADOR (el admin se equivocó al validar) ----------
// Quita al ganador de la figura: borra su registro en `ganadores`, anula su
// reclamo (queda 'invalido', igual que si el admin lo hubiera invalidado) y la
// figura vuelve a estar activa para seguir jugando. Si el sorteo se había
// finalizado solo por quedarse sin figuras activas, vuelve a 'en_juego'.
router.put('/ganadores/:id/revertir', requireAuth, requireAdmin, (req, res) => {
  const g = db.prepare('SELECT * FROM ganadores WHERE id = ?').get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Ganador no encontrado (puede que ya se haya revertido)' });
  const { figurasActivas } = require('./sorteos');
  const { evaluarReclamos } = require('./cartones');

  if (g.pagado && !req.body.confirmarPagado) {
    return res.status(409).json({ error: 'Este premio ya está marcado como pagado. Si lo revertís, el premio ya entregado no se descuenta solo.', requierePagado: true });
  }

  const restantes = db.prepare('SELECT COUNT(*) c FROM ganadores WHERE sorteo_id = ? AND patron = ? AND id != ?').get(g.sorteo_id, g.patron, g.id).c;
  if (!restantes) {
    // Si otra figura depende de esta (ej. Picado tras la figura base) y ya tiene
    // ganadores, no se puede dejar a la figura base sin ganador: primero esa.
    const dependientes = db.prepare('SELECT patron FROM sorteo_patrones WHERE sorteo_id = ? AND activa_tras = ?').all(g.sorteo_id, g.patron);
    const conGanador = dependientes.find((d) => db.prepare('SELECT 1 FROM ganadores WHERE sorteo_id = ? AND patron = ?').get(g.sorteo_id, d.patron));
    if (conGanador) {
      return res.status(400).json({ error: `No se puede revertir: la figura "${conGanador.patron}" depende de esta y ya tiene ganador. Revertí primero ese ganador.` });
    }
  }

  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(g.sorteo_id);
  const figura = db.prepare('SELECT cerrada FROM sorteo_patrones WHERE sorteo_id = ? AND patron = ?').get(g.sorteo_id, g.patron);
  const estabaCerradaOFinalizado = !!(figura && figura.cerrada) || (sorteo && sorteo.estatus === 'finalizado');
  const jugador = g.jugador_id ? db.prepare('SELECT nombre FROM jugadores WHERE id = ?').get(g.jugador_id) : null;

  db.transaction(() => {
    db.prepare('DELETE FROM ganadores WHERE id = ?').run(g.id);
    if (g.carton_id) {
      db.prepare(`UPDATE reclamos SET estado = 'invalido' WHERE sorteo_id = ? AND carton_id = ? AND patron = ? AND estado = 'valido'`).run(g.sorteo_id, g.carton_id, g.patron);
    }
    // Sin más ganadores, la figura vuelve a estar abierta (si el admin la había cerrado).
    if (!restantes) db.prepare('UPDATE sorteo_patrones SET cerrada = 0 WHERE sorteo_id = ? AND patron = ?').run(g.sorteo_id, g.patron);
    if (sorteo && sorteo.estatus === 'finalizado' && figurasActivas(g.sorteo_id).length) {
      db.prepare("UPDATE sorteos SET estatus = 'en_juego' WHERE id = ?").run(g.sorteo_id);
    }
  })();

  if (restantes) require('./cartones').repartirPremio(g.sorteo_id, g.patron); // los que quedan se reparten el premio de la figura
  const io = req.app.get('io');
  io.to(`sorteo-${g.sorteo_id}`).to('admins').emit('ganador-revertido', {
    sorteoId: Number(g.sorteo_id), ganadorId: g.id, patron: g.patron, jugadorId: g.jugador_id, cartonId: g.carton_id,
  });
  io.to(`sorteo-${g.sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(g.sorteo_id) });
  io.emit('sorteos-cambio', {});

  // La figura se reabrió: los cartones que ya la tenían completa (y no habían
  // podido reclamarla mientras estuvo cerrada) generan su reclamo ahora.
  if (estabaCerradaOFinalizado) {
    const cartones = db.prepare("SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id IS NOT NULL AND marcados != '[]'").all(g.sorteo_id);
    cartones.forEach((c) => evaluarReclamos(c, g.sorteo_id, io, { sinRegla: true }));
  }

  registrarLog(req, 'ventas', 'Revirtió un ganador', `${g.patron} — ${jugador ? jugador.nombre : 'N/A'} (Sorteo #${g.sorteo_id})`);
  res.json({ ok: true });
});

module.exports = router;
