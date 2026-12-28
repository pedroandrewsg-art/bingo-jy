// routes/sorteos.js
const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../authMiddleware');
const { obtenerPlantillas } = require('../plantillas');
const { listPatterns, checkPattern, getPatternDef } = require('../patterns');
const { armarEncabezado } = require('../encabezadoSorteo');
const { rangoRegalo, leerRegalo, sincronizarCartasRegalo, cartasRegaloLibres, regalosOtorgados, evaluarRegalosAutomaticos } = require('../regalos');
const WHATSAPP_LIVE_DEFAULTS = require('../whatsappLiveDefaults');
const { registrarLog, registrarLogAgrupado } = require('../logActividad');

const { activarSala, salaInicialParaNuevo, leerMinutosPago } = require('../salaActiva');

const router = express.Router();

// Mapa de dependencias entre figuras: la clave solo se puede ganar después de
// que la figura que apunta ya tenga al menos un ganador en el sorteo. Hoy la
// única figura así es "Picado" (Cartón Lleno extra, jugado después del
// Cartón Lleno original) -- se deja como mapa, no un booleano suelto, por si
// en el futuro se agrega otra figura con la misma necesidad.
const DEPENDENCIAS_FIGURAS = { carton_lleno_picado: 'carton_lleno' };
function activaTrasDe(patron) { return DEPENDENCIAS_FIGURAS[patron] || null; }

// Encabezado/pie de página se guardan también acá (fuera de la tabla sorteos)
// para que sobrevivan aunque se elimine el sorteo — así el admin no tiene que
// volver a escribirlos cada vez que arma un sorteo nuevo.
// Seguridad: con el bot de WhatsApp en modo "Publicar en el grupo" (el modo por defecto) el panel de números queda BLOQUEADO:
// nadie puede pinchar números a mano y solo canta el sorteador automático. Para cantar a mano hay que poner el bot en "Leer del grupo".
function botEnModoPublicar() {
  const fila = db.prepare("SELECT value FROM settings WHERE key = 'whatsapp_bot_modo'").get();
  return !fila || fila.value !== 'leer';
}

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : '';
}
function setSetting(key, value) {
  const info = db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(value, key);
  if (!info.changes) db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, value);
}

// Textos/emoji configurables del módulo "WhatsApp Live" (ver whatsappLiveDefaults.js).
// Sin `|| DEFAULT` a propósito: db.js ya siembra estas claves al arrancar, así
// que la fila siempre existe — pero un admin puede guardar un valor vacío
// intencionalmente (ej. "no quiero pie de página"), y '' también es falsy en
// JS, así que `|| DEFAULT` repondría el default cada vez que alguien lo borra.
function getWhatsappLiveSettings() {
  const out = {};
  Object.keys(WHATSAPP_LIVE_DEFAULTS).forEach((k) => { out[k] = getSetting(k); });
  return out;
}

const EMOJI_DIGITS = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
function numeroAEmojis(num) {
  return String(num).padStart(2, '0').split('').map((d) => EMOJI_DIGITS[+d]).join('');
}

// Cartones de un sorteo (con el nombre de su dueño si tiene) agrupados por conjunto/combo.
// Un conjunto siempre se vende completo, así que comparte estado y dueño entre sus cartones.
function cartonesConDueno(sorteoId) {
  const rg = rangoRegalo(db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteoId));
  // Las cartas del rango de regalo que todavía no se entregaron NO son cartas a la
  // venta: no salen como "libres" en las listas de WhatsApp. Las ya entregadas sí (con 🎁).
  const sinRegaloLibre = rg ? 'AND NOT (c.grupo BETWEEN ? AND ? AND c.estado = \'disponible\')' : '';
  return db
    .prepare(
      `SELECT c.numero, c.estado, c.grupo, c.es_regalo, j.nombre FROM cartones c LEFT JOIN jugadores j ON j.id = c.owner_id
       WHERE c.sorteo_id = ? ${sinRegaloLibre} ORDER BY c.numero ASC`
    )
    .all(...(rg ? [sorteoId, rg.desde, rg.hasta] : [sorteoId]));
}

function agruparPorConjunto(rows) {
  const mapa = new Map();
  rows.forEach((r) => {
    if (!mapa.has(r.grupo)) mapa.set(r.grupo, []);
    mapa.get(r.grupo).push(r);
  });
  return [...mapa.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([grupo, cards]) => ({
      grupo,
      numeros: cards.map((c) => c.numero),
      disponible: cards.every((c) => c.estado === 'disponible'),
      pagado: cards.every((c) => c.estado === 'pagado'),
      esRegalo: cards.some((c) => c.es_regalo),
      nombre: cards.find((c) => c.nombre)?.nombre,
    }));
}

// Mismo formato de siempre (#N / dígitos-emoji), pero el número mostrado es el del
// conjunto (grupo de venta), no el del cartón físico individual.
function etiquetaConjunto(g) {
  return '#' + g.grupo;
}
function etiquetaConjuntoEmoji(g) {
  return numeroAEmojis(g.grupo);
}

// Encabezado que realmente se usa en la Lista Completa: el generado con los
// datos del sorteo si tiene activado "Usar la información del sorteo", y si no
// el texto manual (que se conserva aunque se alterne la opción).
function encabezadoEfectivo(sorteo) {
  if (!sorteo.encabezado_auto) return sorteo.encabezado;
  // Los montos por figura salen de computeStats (premio ya calculado según el
  // modo: monto fijo, o % del premio acumulado).
  const stats = computeStats(sorteo.id) || { figuras: [] };
  // premioMax: el premio de la figura con TODAS las cartas vendidas (solo por porcentaje); es el monto que siempre se
  // muestra en la lista de WhatsApp (ver encabezadoSorteo.js).
  const figuras = stats.figuras.map((f) => ({ label: f.label, premio: f.premio, porcentaje: f.porcentaje, premioMax: f.premioMax }));
  return armarEncabezado(sorteo, figuras);
}

// Candado de bolillas: activo salvo que la admin lo haya apagado a propósito (setting 'bloqueo_bolillas' = '0').
function bolillasBloqueadas() {
  return getSetting('bloqueo_bolillas') !== '0';
}

function computeStats(sorteoId) {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteoId);
  if (!sorteo) return null;
  // Se cuenta por "Carta" (grupo/combo), no por cartón físico: un combo x4
  // vendido cuenta como 1, no 4 — la representación numérica es siempre la carta.
  // Los cartones de regalo (es_regalo=1) no cuentan como venta: se excluyen de
  // vendidos/pagados/totalCartones para que las estadísticas reflejen solo lo
  // que efectivamente se vende.
  const vendidos = db.prepare("SELECT COUNT(DISTINCT grupo) c FROM cartones WHERE sorteo_id = ? AND estado IN ('vendido','pagado') AND es_regalo = 0").get(sorteoId).c;
  const pagados = db.prepare("SELECT COUNT(DISTINCT grupo) c FROM cartones WHERE sorteo_id = ? AND estado = 'pagado' AND es_regalo = 0").get(sorteoId).c;
  // Las cartas reservadas para regalo (rango del sorteo) no están a la venta.
  const rg = rangoRegalo(sorteo);
  const totalCartones = rg
    ? db.prepare('SELECT COUNT(DISTINCT grupo) c FROM cartones WHERE sorteo_id = ? AND es_regalo = 0 AND grupo NOT BETWEEN ? AND ?').get(sorteoId, rg.desde, rg.hasta).c
    : db.prepare('SELECT COUNT(DISTINCT grupo) c FROM cartones WHERE sorteo_id = ? AND es_regalo = 0').get(sorteoId).c;
  const regaloTotal = rg ? rg.hasta - rg.desde + 1 : 0;
  const regaloEntregadas = regalosOtorgados(sorteoId);
  const regaloLibres = rg ? cartasRegaloLibres(sorteo).length : 0;
  const recaudado = db
    .prepare("SELECT COALESCE(SUM(monto),0) s FROM ventas WHERE sorteo_id = ? AND estatus = 'completado'")
    .get(sorteoId).s;

  const figurasRows = db
    .prepare('SELECT patron, porcentaje, monto, cerrada, activa_tras, cierre_pospuesto FROM sorteo_patrones WHERE sorteo_id = ? ORDER BY orden ASC, id ASC')
    .all(sorteoId);
  // Premio total máximo (por porcentaje): todas las cartas a la venta vendidas, menos la ganancia del admin.
  const premioTotalMax = sorteo.modo_premio === 'porcentaje' ? +(totalCartones * sorteo.costo * (1 - sorteo.porcentaje_ganancia / 100)).toFixed(2) : 0;

  // La ganancia del admin depende del modo de premio del sorteo:
  //  - porcentaje: la ganancia es el % configurado, el resto es el premio acumulado.
  //  - monto_fijo: los premios ya son montos fijos definidos; la ganancia es
  //    simplemente lo que sobra de lo recaudado (no depende de ningún %).
  //  - sin_premio: todavía no hay montos definidos, así que no hay premio que
  //    restar — todo lo recaudado es ganancia por ahora.
  let gananciaActual;
  let premioAcumulado;
  if (sorteo.modo_premio === 'monto_fijo') {
    const totalMontosFijos = +figurasRows.reduce((s, f) => s + (f.monto || 0), 0).toFixed(2);
    premioAcumulado = totalMontosFijos;
    gananciaActual = +(recaudado - totalMontosFijos).toFixed(2);
  } else if (sorteo.modo_premio === 'sin_premio') {
    premioAcumulado = 0;
    gananciaActual = recaudado;
  } else {
    gananciaActual = +(recaudado * (sorteo.porcentaje_ganancia / 100)).toFixed(2);
    premioAcumulado = +(recaudado - gananciaActual).toFixed(2);
  }

  // Incluye todo lo necesario para reconstruir la ventana de "¡BINGO!" desde
  // esta sola consulta (grid, marcados, color, dueño) — así el frontend no
  // depende únicamente del evento de socket en vivo para mostrarla; puede
  // reconstruirla igual de completa a partir de un simple GET (reconexión,
  // sondeo periódico, etc.), robusto ante desconexiones de WebSocket en
  // celulares (pantalla bloqueada, cambio de red, app en segundo plano).
  // Puede haber varios ganadores para la misma figura (bingo "corrido": 2+
  // jugadores completan la figura casi al mismo tiempo y el admin valida a
  // todos) — por eso esto es un array por patrón, no un ganador único.
  const ganadoresRows = db
    .prepare(
      `SELECT g.id AS ganador_id, g.patron, g.premio, g.fecha, g.jugador_id, g.carton_id, g.jugado_por_nombre,
              j.nombre AS jugador_nombre, c.numero AS carton_numero, c.grupo AS carton_grupo,
              c.letra AS carton_letra, c.color AS carton_color, c.grid AS carton_grid, COALESCE(g.marcados, c.marcados) AS carton_marcados
       FROM ganadores g LEFT JOIN jugadores j ON j.id = g.jugador_id LEFT JOIN cartones c ON c.id = g.carton_id
       WHERE g.sorteo_id = ? ORDER BY g.fecha ASC, g.id ASC`
    )
    .all(sorteoId);
  const ganadoresPorPatron = new Map();
  ganadoresRows.forEach((g) => {
    if (!ganadoresPorPatron.has(g.patron)) ganadoresPorPatron.set(g.patron, []);
    ganadoresPorPatron.get(g.patron).push(g);
  });
  const patronesCatalogo = new Map(listPatterns().map((p) => [p.key, p]));
  const patronesConPendiente = new Set(db.prepare("SELECT DISTINCT patron FROM reclamos WHERE sorteo_id = ? AND estado = 'pendiente'").all(sorteoId).map((r) => r.patron));
  const figuras = figurasRows.map((f) => {
    const ganadoresFigura = ganadoresPorPatron.get(f.patron) || [];
    const premio = sorteo.modo_premio === 'monto_fijo' ? +(f.monto || 0).toFixed(2)
      : sorteo.modo_premio === 'sin_premio' ? 0
      : +(premioAcumulado * (f.porcentaje / 100)).toFixed(2);
    // Premio MÁXIMO de la figura: lo que sería con TODAS las cartas a la venta vendidas. Es lo que se muestra en las
    // listas cuando el sorteo es por porcentajes (no el % ni lo acumulado hasta ahora, que arranca en 0).
    const premioMax = sorteo.modo_premio === 'porcentaje' ? +(premioTotalMax * (f.porcentaje / 100)).toFixed(2) : premio;
    // "Bloqueada": tiene una figura base (activa_tras) que todavía no tiene
    // ningún ganador -- no acepta reclamos hasta entonces (ver figurasActivas).
    const bloqueada = !!f.activa_tras && !ganadoresPorPatron.has(f.activa_tras);
    return {
      patron: f.patron,
      label: patronesCatalogo.get(f.patron)?.label || f.patron,
      preview: patronesCatalogo.get(f.patron)?.preview || null,
      porcentaje: f.porcentaje,
      monto: f.monto,
      premio,
      premioMax,
      cerrada: !!f.cerrada,
      // Ya tiene ganador(es) validado(s), no quedan reclamos pendientes de esta figura y el admin no dijo "esperar":
      // el panel le pregunta (en todas sus sesiones) si quiere cerrarla.
      porCerrar: !f.cerrada && !f.cierre_pospuesto && sorteo.estatus === 'en_juego' && ganadoresFigura.length > 0 && !patronesConPendiente.has(f.patron),
      activaTras: f.activa_tras || null,
      activaTrasLabel: f.activa_tras ? (patronesCatalogo.get(f.activa_tras)?.label || f.activa_tras) : null,
      bloqueada,
      ganada: ganadoresFigura.length > 0,
      // Se mantiene `ganador` (singular, el primero) por compatibilidad con
      // código que todavía no fue migrado a la lista; el frontend nuevo usa `ganadores`.
      ganador: ganadoresFigura[0] ? {
        ganadorId: ganadoresFigura[0].ganador_id,
        jugador: ganadoresFigura[0].jugador_nombre,
        jugadorId: ganadoresFigura[0].jugador_id,
        cartonId: ganadoresFigura[0].carton_id,
        cartonNumero: ganadoresFigura[0].carton_numero,
        grupo: ganadoresFigura[0].carton_grupo,
        letra: ganadoresFigura[0].carton_letra,
        color: ganadoresFigura[0].carton_color,
        grid: ganadoresFigura[0].carton_grid ? JSON.parse(ganadoresFigura[0].carton_grid) : null,
        marcados: ganadoresFigura[0].carton_marcados ? JSON.parse(ganadoresFigura[0].carton_marcados) : null,
        fecha: ganadoresFigura[0].fecha,
        premio: ganadoresFigura[0].premio,
        jugadoPorNombre: ganadoresFigura[0].jugado_por_nombre,
      } : null,
      ganadores: ganadoresFigura.map((g) => ({
        ganadorId: g.ganador_id,
        jugador: g.jugador_nombre,
        jugadorId: g.jugador_id,
        cartonId: g.carton_id,
        cartonNumero: g.carton_numero,
        grupo: g.carton_grupo,
        letra: g.carton_letra,
        color: g.carton_color,
        grid: g.carton_grid ? JSON.parse(g.carton_grid) : null,
        marcados: g.carton_marcados ? JSON.parse(g.carton_marcados) : null,
        fecha: g.fecha,
        premio: g.premio,
        jugadoPorNombre: g.jugado_por_nombre,
      })),
    };
  });

  const numerosExtraidos = JSON.parse(sorteo.numeros_extraidos || '[]');

  return { ...sorteo, bolillasBloqueadas: bolillasBloqueadas(), reclamosPendientes: [], regaloActivo: !!sorteo.regalo_activo, regaloTotal, regaloEntregadas, regaloLibres, vendidos, pagados, totalCartones, recaudado, gananciaActual, premioAcumulado, premioTotalMax, figuras, numerosExtraidos, cantadorActivo: !!sorteo.cantador_activo, soloCantados: !!sorteo.solo_cantados, vozAnuncianteActiva: !!sorteo.voz_anunciante_activo, sorteadorAutoEstado: sorteo.sorteador_auto_estado, panelBloqueado: !!sorteo.panel_bloqueado || botEnModoPublicar(), panelBloqueadoPorBot: botEnModoPublicar() };
}

// Figuras de un sorteo que todavía aceptan ganadores (compartida con
// routes/cartones.js, que la usa para decidir contra qué figuras evaluar el
// marcado manual de un jugador). Una figura sigue "activa" aunque ya tenga
// uno o más ganadores — varios jugadores pueden pegar bingo legítimamente en
// la misma figura (bingo "corrido") — hasta que el admin la cierra a mano
// con "Cerrar figura" (columna `cerrada`).
// Una figura con `activa_tras` (ej. "Picado") solo cuenta como activa una vez
// que la figura de la que depende ya tiene al menos un ganador registrado --
// así nadie puede reclamarla antes de tiempo (ver DEPENDENCIAS_FIGURAS arriba).
function figurasActivas(sorteoId) {
  return db
    .prepare(
      `SELECT sp.patron FROM sorteo_patrones sp
       WHERE sp.sorteo_id = ? AND sp.cerrada = 0
         AND (sp.activa_tras IS NULL OR EXISTS (
           SELECT 1 FROM ganadores g WHERE g.sorteo_id = sp.sorteo_id AND g.patron = sp.activa_tras
         ))`
    )
    .all(sorteoId)
    .map((r) => r.patron);
}

router.get('/patrones', (req, res) => {
  res.json({ patrones: listPatterns() });
});

// ---------- VERIFICACIÓN PÚBLICA (sin login) ----------
// Para que un jugador confirme, antes de entrar, si su nombre/número ya
// está en la lista de un sorteo en curso — mismo dato que ya se comparte
// como texto por WhatsApp, solo que buscable dentro de la app.
router.get('/publicos', (req, res) => {
  const rows = db
    .prepare("SELECT id, color, nombre, fecha_hora, estatus FROM sorteos WHERE estatus IN ('activo','en_juego') ORDER BY fecha_hora ASC")
    .all()
    // Figuras que se juegan (para mostrarlas en "Jugar mis cartones" y en la consulta).
    .map((r) => ({
      ...r,
      figuras: (computeStats(r.id)?.figuras || []).map((f) => ({ patron: f.patron, label: f.label, preview: f.preview, cerrada: f.cerrada, bloqueada: f.bloqueada, ganada: !!f.ganada })),
    }));
  res.json({ sorteos: rows });
});

router.get('/:id/lista-publica', (req, res) => {
  const sorteo = db.prepare('SELECT id FROM sorteos WHERE id = ?').get(req.params.id);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  const conjuntos = agruparPorConjunto(cartonesConDueno(req.params.id)).filter((g) => !g.disponible);
  res.json({
    lista: conjuntos.map((g) => ({ etiqueta: etiquetaConjunto(g), nombre: g.nombre || '', pagado: g.pagado })),
  });
});

router.get('/', requireAuth, requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT id FROM sorteos ORDER BY id DESC').all();
  res.json({ sorteos: rows.map((r) => computeStats(r.id)) });
});

router.get('/activos', requireAuth, (req, res) => {
  const rows = db.prepare("SELECT id FROM sorteos WHERE estatus IN ('activo','en_juego','pausado') ORDER BY fecha_hora ASC").all();
  res.json({ sorteos: rows.map((r) => computeStats(r.id)) });
});

router.get('/:id', requireAuth, (req, res) => {
  const s = computeStats(req.params.id);
  if (!s) return res.status(404).json({ error: 'Sorteo no encontrado' });
  res.json({ sorteo: s });
});

router.post('/', requireAuth, requireAdmin, (req, res) => {
  const {
    fecha_hora, rango_desde, rango_hasta, color, tipo_venta, costo, porcentaje_ganancia, figuras,
  } = req.body;
  const modoPremio = ['porcentaje', 'monto_fijo', 'sin_premio'].includes(req.body.modo_premio) ? req.body.modo_premio : 'porcentaje';

  if (!fecha_hora || rango_desde == null || rango_hasta == null || !color || !tipo_venta || costo == null || porcentaje_ganancia == null || !Array.isArray(figuras) || !figuras.length) {
    return res.status(400).json({ error: 'Faltan campos requeridos' });
  }
  // Se pueden vender cartones de varios sorteos en simultáneo (ej. el de las
  // 3pm y el de las 5pm abiertos a la vez) -- el único límite real es no
  // tener dos EN JUEGO (cantando números) al mismo tiempo, para que el bot de
  // WhatsApp nunca quede sin saber a cuál de los dos pertenece un número
  // dicho por voz (ver esa traba en sockets/index.js, iniciarJuego).
  const nombre = typeof req.body.nombre === 'string' ? req.body.nombre.trim() : '';
  const patronesValidos = new Set(listPatterns().map((p) => p.key));
  const patronesCatalogo = new Map(listPatterns().map((p) => [p.key, p]));
  const patronesElegidos = new Set(figuras.map((f) => f.patron));
  for (const f of figuras) {
    if (!patronesValidos.has(f.patron)) return res.status(400).json({ error: `Patrón inválido: ${f.patron}` });
    if (modoPremio === 'porcentaje' && (typeof f.porcentaje !== 'number' || f.porcentaje <= 0)) {
      return res.status(400).json({ error: 'Cada figura debe tener un % mayor a 0' });
    }
    if (modoPremio === 'monto_fijo' && (typeof f.monto !== 'number' || f.monto <= 0)) {
      return res.status(400).json({ error: 'Cada figura debe tener un monto en Bs mayor a 0' });
    }
    const base = activaTrasDe(f.patron);
    if (base && !patronesElegidos.has(base)) {
      return res.status(400).json({ error: `Para jugar "${patronesCatalogo.get(f.patron)?.label || f.patron}" primero debes elegir "${patronesCatalogo.get(base)?.label || base}"` });
    }
  }
  if (modoPremio === 'porcentaje') {
    const sumaPorcentajes = +figuras.reduce((s, f) => s + f.porcentaje, 0).toFixed(2);
    if (sumaPorcentajes !== 100) {
      return res.status(400).json({ error: `El % de las figuras debe sumar 100 (suma actual: ${sumaPorcentajes})` });
    }
  }
  const desde = parseInt(rango_desde, 10);
  const hasta = parseInt(rango_hasta, 10);
  if (hasta < desde) return res.status(400).json({ error: 'El rango es inválido' });
  const regalo = leerRegalo(req.body, desde, hasta, tipo_venta);
  if (regalo.error) return res.status(400).json({ error: regalo.error });
  // El rango (desde-hasta) representa cuántos combos/grupos de venta hay, no cartones físicos:
  // con combo x4, "100" cartones son en realidad 100 grupos de 4 = 400 cartones físicos.
  const totalGrupos = hasta - desde + 1;
  const total = totalGrupos * tipo_venta;
  // Si no se manda nada, el sorteo nace CERRADO (el admin lo abre a mano
  // después desde el panel) — a diferencia del DEFAULT 1 de la columna, que
  // es solo para no romper sorteos ya existentes al migrar (ver db.js).
  // En Bingo J&V no se abren ni se cierran ventas: el sorteo siempre queda habilitado.
  const ventasHabilitadas = req.body.ventas_habilitadas === undefined ? 1 : (req.body.ventas_habilitadas ? 1 : 0);
  const mp = leerMinutosPago(req.body.minutos_pago);
  if (mp.error) return res.status(400).json({ error: mp.error });
  // "Usar la información del sorteo" en el encabezado de la lista de WhatsApp.
  const encabezadoAuto = req.body.encabezado_auto ? 1 : 0;

  const info = db
    .prepare(
      `INSERT INTO sorteos (fecha_hora, rango_desde, rango_hasta, color, tipo_venta, costo, porcentaje_ganancia, modo_premio, patron, estatus, numeros_extraidos, encabezado, pie_pagina, ventas_habilitadas, nombre, encabezado_auto)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'activo', '[]', ?, ?, ?, ?, ?)`
    )
    .run(fecha_hora, desde, hasta, color, tipo_venta, costo, porcentaje_ganancia, modoPremio, figuras[0].patron, getSetting('default_encabezado'), getSetting('default_pie_pagina'), ventasHabilitadas, nombre, encabezadoAuto);
  const sorteoId = info.lastInsertRowid;
  db.prepare('UPDATE sorteos SET minutos_pago = ?, sala_activa = ? WHERE id = ?').run(mp.valor || null, salaInicialParaNuevo(sorteoId), sorteoId);
  if (regalo.activo) db.prepare('UPDATE sorteos SET regalo_activo = 1, regalo_desde = ?, regalo_hasta = ?, regalo_cada = ? WHERE id = ?').run(regalo.desde, regalo.hasta, regalo.cada, sorteoId);

  const insertFigura = db.prepare('INSERT INTO sorteo_patrones (sorteo_id, patron, porcentaje, monto, orden, activa_tras) VALUES (?, ?, ?, ?, ?, ?)');
  figuras.forEach((f, i) => insertFigura.run(sorteoId, f.patron, f.porcentaje || 0, f.monto != null ? f.monto : null, i, activaTrasDe(f.patron)));

  try {
    const plantillas = obtenerPlantillas(color, tipo_venta, desde, hasta);
    const insertCard = db.prepare(
      `INSERT INTO cartones (numero, color, grid, sorteo_id, grupo, letra, estado, marcados)
       VALUES (?, ?, ?, ?, ?, ?, 'disponible', '[]')`
    );
    const tx = db.transaction((rows) => {
      rows.forEach((p) => insertCard.run(p.numero, color, p.grid, sorteoId, p.carta, p.letra));
    });
    tx(plantillas);
    // Cartas de regalo "aparte" (fuera del rango de venta): se crean además de las de venta.
    if (regalo.activo) sincronizarCartasRegalo(sorteoId, color, tipo_venta, desde, hasta, regalo, false);
  } catch (e) {
    db.prepare('DELETE FROM cartones WHERE sorteo_id = ?').run(sorteoId);
    db.prepare('DELETE FROM sorteos WHERE id = ?').run(sorteoId);
    return res.status(400).json({ error: e.message });
  }

  req.app.get('io').emit('sorteos-cambio', {});
  registrarLog(req, 'sorteos', 'Creó un sorteo', `${color} · ${fecha_hora}`);
  res.json({ sorteo: computeStats(sorteoId) });
});

// Campos que afectan lo que ve cualquiera mirando la lista de sorteos (no solo
// quien está dentro del panel de ese sorteo en particular).
const CAMPOS_VISIBLES_EN_LISTA = ['fecha_hora', 'color', 'costo', 'porcentaje_ganancia', 'estatus', 'ventas_habilitadas', 'nombre', 'minutos_pago', 'sala_activa'];

// El administrador elige qué sorteo se juega en la Sala de Juego de los jugadores (solo uno a la vez).
router.put('/:id/sala-activa', requireAuth, requireAdmin, (req, res) => {
  const sorteo = db.prepare('SELECT id, color, nombre, estatus FROM sorteos WHERE id = ?').get(req.params.id);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  if (sorteo.estatus === 'finalizado') return res.status(400).json({ error: 'Este sorteo ya finalizó.' });
  activarSala(sorteo.id);
  const io = req.app.get('io');
  io.emit('sorteos-cambio', {});
  io.emit('cartones-actualizados', { sorteoId: sorteo.id });
  registrarLog(req, 'sorteos', 'Activó un sorteo en la sala de juego', sorteo.nombre || `#${sorteo.id} · ${sorteo.color}`);
  res.json({ sorteo: computeStats(sorteo.id) });
});

router.put('/:id', requireAuth, requireAdmin, (req, res) => {
  const id = req.params.id;
  const existing = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'No encontrado' });
  const fields = ['fecha_hora', 'color', 'costo', 'porcentaje_ganancia', 'estatus', 'encabezado', 'pie_pagina', 'ventas_habilitadas', 'nombre', 'encabezado_auto', 'minutos_pago'];
  if (req.body.minutos_pago !== undefined) {
    const mp = leerMinutosPago(req.body.minutos_pago);
    if (mp.error) return res.status(400).json({ error: mp.error });
    req.body.minutos_pago = mp.valor;
  }
  // Cartas de regalo: se valida la configuración completa (lo enviado + lo que ya tenía).
  let nuevoRegalo = null;
  if (['regalo_activo', 'regalo_desde', 'regalo_hasta', 'regalo_cada'].some((k) => req.body[k] !== undefined)) {
    const mezcla = {
      regalo_activo: req.body.regalo_activo !== undefined ? req.body.regalo_activo : existing.regalo_activo,
      regalo_desde: req.body.regalo_desde !== undefined ? req.body.regalo_desde : existing.regalo_desde,
      regalo_hasta: req.body.regalo_hasta !== undefined ? req.body.regalo_hasta : existing.regalo_hasta,
      regalo_cada: req.body.regalo_cada !== undefined ? req.body.regalo_cada : existing.regalo_cada,
    };
    nuevoRegalo = leerRegalo(mezcla, existing.rango_desde, existing.rango_hasta, existing.tipo_venta);
    if (nuevoRegalo.error) return res.status(400).json({ error: nuevoRegalo.error });
    // Solo se revisa el rango si realmente cambia (o si se acaba de activar): cambiar el "cada cuántas" nunca debe bloquearse.
    const cambiaRango = !existing.regalo_activo || nuevoRegalo.desde !== existing.regalo_desde || nuevoRegalo.hasta !== existing.regalo_hasta;
    if (nuevoRegalo.activo && cambiaRango && nuevoRegalo.modo === 'dentro') {
      // El rango no puede pisar cartas ya asignadas a la venta, ni dejar fuera regalos automáticos ya entregados.
      const pisadas = db
        .prepare("SELECT DISTINCT grupo FROM cartones WHERE sorteo_id = ? AND grupo BETWEEN ? AND ? AND estado != 'disponible' AND es_regalo = 0 ORDER BY grupo")
        .all(id, nuevoRegalo.desde, nuevoRegalo.hasta).map((r) => r.grupo);
      if (pisadas.length) return res.status(400).json({ error: `Ese rango incluye cartas que ya están asignadas: ${pisadas.slice(0, 10).join(', ')}. Elige otro rango.` });
    }
    // Crea/quita las cartas de regalo "aparte" según el nuevo rango. Si queda alguna ya entregada
    // fuera del nuevo rango, avisa (activo) o la conserva (al desactivar los regalos).
    const sync = sincronizarCartasRegalo(id, existing.color, existing.tipo_venta, existing.rango_desde, existing.rango_hasta, nuevoRegalo, !!nuevoRegalo.activo);
    if (sync.error) return res.status(400).json({ error: sync.error });
  }
  // Precio del cartón editable en cualquier momento: debe ser un número válido (las compras ya hechas conservan su monto en `ventas`).
  if (req.body.costo !== undefined) {
    const costoNuevo = Number(req.body.costo);
    if (req.body.costo === '' || req.body.costo === null || !Number.isFinite(costoNuevo) || costoNuevo < 0) return res.status(400).json({ error: 'El precio debe ser un número válido (0 o más).' });
    req.body.costo = +costoNuevo.toFixed(2);
  }
  const updates = [];
  const values = [];
  fields.forEach((f) => {
    if (req.body[f] !== undefined) {
      updates.push(`${f} = ?`);
      values.push(f === 'nombre' ? String(req.body[f]).trim() : f === 'encabezado_auto' ? (req.body[f] ? 1 : 0) : req.body[f]);
    }
  });
  if (updates.length) {
    values.push(id);
    db.prepare(`UPDATE sorteos SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    // Al empezar a cantar, ese sorteo pasa a ser el de la sala de juego (los jugadores tienen que ver las cartas que se están jugando).
    if (req.body.estatus === 'en_juego') activarSala(id);
    if (req.body.estatus === 'finalizado') require('../historial').guardarHistorialSeguro(id);
  }
  if (nuevoRegalo) {
    db.prepare('UPDATE sorteos SET regalo_activo = ?, regalo_desde = ?, regalo_hasta = ?, regalo_cada = ? WHERE id = ?').run(nuevoRegalo.activo, nuevoRegalo.desde, nuevoRegalo.hasta, nuevoRegalo.cada, id);
    // Si se activó o se bajó el "cada cuántas", quien ya tenía cartas pagadas recibe lo que le corresponde.
    if (nuevoRegalo.activo) {
      const sorteoAct = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(id);
      const duenos = db.prepare("SELECT DISTINCT owner_id FROM cartones WHERE sorteo_id = ? AND estado = 'pagado' AND es_regalo = 0 AND owner_id IS NOT NULL").all(id);
      duenos.forEach((d) => evaluarRegalosAutomaticos(sorteoAct, d.owner_id));
    }
    req.app.get('io').to(`sorteo-${id}`).emit('cartones-actualizados', { sorteoId: Number(id) });
    req.app.get('io').emit('sorteos-cambio', {});
  }
  // Guarda una copia fuera de la tabla sorteos: así el encabezado/pie que el
  // admin ya armó sigue disponible (y se usa de nuevo en el próximo sorteo)
  // aunque este sorteo se elimine más adelante.
  if (req.body.encabezado !== undefined) setSetting('default_encabezado', req.body.encabezado);
  if (req.body.pie_pagina !== undefined) setSetting('default_pie_pagina', req.body.pie_pagina);
  if (CAMPOS_VISIBLES_EN_LISTA.some((f) => req.body[f] !== undefined)) {
    req.app.get('io').emit('sorteos-cambio', {});
  }
  // encabezado/pie_pagina van con log agrupado, no aca: WhatsappLivePanel los
  // autoguarda solo (cada vez que el admin deja de escribir), asi que
  // registrarlos como "Editó un sorteo" inundaria el registro con una fila
  // por cada tecla -- esta ruta generica tambien recibe esas dos llamadas.
  const huboCambioRelevante =
    ['fecha_hora', 'color', 'costo', 'porcentaje_ganancia', 'estatus'].some((f) => req.body[f] !== undefined) ||
    req.body.pronto_pago_activo !== undefined;
  if (huboCambioRelevante) registrarLog(req, 'sorteos', 'Editó un sorteo', `Sorteo #${id} (${existing.color})`);
  // En cambio, si se registran, pero agrupadas: ediciones dentro de una
  // ventana de 2 minutos actualizan la misma fila del log en vez de crear
  // una nueva (una pausa mas larga cuenta como una edicion aparte).
  if (req.body.encabezado !== undefined || req.body.pie_pagina !== undefined) {
    const campos = [];
    if (req.body.encabezado !== undefined) campos.push('encabezado');
    if (req.body.pie_pagina !== undefined) campos.push('pie de página');
    const claveGrupo = `Sorteo #${id} (${existing.color})`;
    registrarLogAgrupado(req, 'sorteos', 'Editó el encabezado/pie de WhatsApp', `${claveGrupo} — ${campos.join(' y ')}`, claveGrupo);
  }
  res.json({ sorteo: computeStats(id) });
});

router.delete('/:id', requireAuth, requireAdmin, (req, res) => {
  // Seguridad: borrar una partida EN JUEGO con números cantados tira las bolillas, marcas, reclamos y ganadores en
  // medio del juego. Se permite, pero solo con confirmación explícita (?forzar=1): el panel la pide con un aviso
  // fuerte antes de volver a llamar. Terminado (o sin números) se elimina directo; antes se guarda la copia en el historial.
  const jugado = db.prepare('SELECT estatus, numeros_extraidos FROM sorteos WHERE id = ?').get(req.params.id);
  const enPartida = !!jugado && jugado.estatus === 'en_juego' && JSON.parse(jugado.numeros_extraidos || '[]').length > 0;
  if (enPartida && req.query.forzar !== '1') {
    const n = JSON.parse(jugado.numeros_extraidos || '[]').length;
    return res.status(409).json({ error: `Este sorteo está EN JUEGO con ${n} número${n === 1 ? '' : 's'} cantado${n === 1 ? '' : 's'}. Si lo eliminas se pierde la partida en curso (bolillas, marcas, reclamos y ganadores) y los jugadores se quedan sin sala.`, requiereForzar: true });
  }
  // Si el sorteador automático seguía soltando bolas de este sorteo, se detiene antes de borrarlo.
  if (enPartida) {
    try { require('../sorteadorAuto').detener(req.params.id, req.app.get('io')); } catch (e) { /* no estaba corriendo */ }
  }
  // Antes de borrarlo, si ya se jugó queda una copia en el historial (con sus participantes).
  require('../historial').guardarHistorialSeguro(req.params.id);
  const sorteo = db.prepare('SELECT color, fecha_hora FROM sorteos WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM reclamos WHERE sorteo_id = ?').run(req.params.id);
  db.prepare('DELETE FROM ganadores WHERE sorteo_id = ?').run(req.params.id);
  db.prepare('DELETE FROM ventas WHERE sorteo_id = ?').run(req.params.id);
  db.prepare('DELETE FROM cartones WHERE sorteo_id = ?').run(req.params.id);
  db.prepare('DELETE FROM tablero_marcas WHERE sorteo_id = ?').run(req.params.id);
  db.prepare('DELETE FROM sorteos WHERE id = ?').run(req.params.id);
  req.app.get('io').emit('sorteos-cambio', {});
  registrarLog(req, 'sorteos', 'Eliminó un sorteo', sorteo ? `Sorteo #${req.params.id} (${sorteo.color} · ${sorteo.fecha_hora})` : `Sorteo #${req.params.id}`);
  res.json({ ok: true });
});

// Saca una figura del juego activo (ej. se decide no jugarla más). No se puede
// quitar una figura que ya tiene ganador registrado.
router.delete('/:id/figuras/:patron', requireAuth, requireAdmin, (req, res) => {
  const { id, patron } = req.params;
  const yaGanada = db.prepare('SELECT id FROM ganadores WHERE sorteo_id = ? AND patron = ?').get(id, patron);
  if (yaGanada) return res.status(400).json({ error: 'No se puede eliminar una figura que ya fue ganada' });
  const info = db.prepare('DELETE FROM sorteo_patrones WHERE sorteo_id = ? AND patron = ?').run(id, patron);
  if (!info.changes) return res.status(404).json({ error: 'Figura no encontrada en este sorteo' });

  const io = req.app.get('io');
  io.emit('sorteos-cambio', {});
  io.to(`sorteo-${id}`).emit('cartones-actualizados', { sorteoId: Number(id) });

  if (!figurasActivas(id).length) {
    db.prepare(`UPDATE sorteos SET estatus = 'finalizado' WHERE id = ?`).run(id);
    require('../historial').guardarHistorialSeguro(id); // queda en el historial
    io.to(`sorteo-${id}`).emit('sorteo-finalizado', { sorteoId: Number(id) });
    io.emit('sorteos-cambio', {});
  }

  registrarLog(req, 'sorteos', 'Quitó una figura', `${patron} (Sorteo #${id})`);
  res.json({ sorteo: computeStats(id) });
});

// Cierra una figura que ya tiene uno o más ganadores validados, para dejar
// de aceptar más reclamos de esa figura (bingo "corrido": el admin junta
// todos los bingos simultáneos y después cierra). A diferencia de DELETE
// /figuras/:patron (que saca una figura sin ganador), acá la figura y su(s)
// ganador(es) quedan intactos como historial — solo se marca `cerrada`.
router.put('/:id/figuras/:patron/cerrar', requireAuth, requireAdmin, (req, res) => {
  const { id, patron } = req.params;
  const info = db.prepare('UPDATE sorteo_patrones SET cerrada = 1 WHERE sorteo_id = ? AND patron = ?').run(id, patron);
  if (!info.changes) return res.status(404).json({ error: 'Figura no encontrada en este sorteo' });

  const io = req.app.get('io');
  io.emit('sorteos-cambio', {});
  io.to(`sorteo-${id}`).emit('cartones-actualizados', { sorteoId: Number(id) });
  io.to(`sorteo-${id}`).to('admins').emit('admin-sync', { sorteoId: Number(id), tipo: 'figura-cerrada', patron });

  if (!figurasActivas(id).length) {
    db.prepare(`UPDATE sorteos SET estatus = 'finalizado' WHERE id = ?`).run(id);
    require('../historial').guardarHistorialSeguro(id); // queda en el historial
    io.to(`sorteo-${id}`).emit('sorteo-finalizado', { sorteoId: Number(id) });
    io.emit('sorteos-cambio', {});
  }
  // Bingo corrido: las bolillas cantadas y las marcas de los cartones NO se resetean ni se
  // tocan al cerrar una figura y pasar a la siguiente -- quedan como estaban. Un cartón que ya
  // tenía completa la próxima figura con lo marcado hasta ahora se detecta solo con la próxima
  // bolilla que se cante (evaluarReclamos corre contra TODAS las figuras activas en ese momento).

  registrarLog(req, 'sorteos', 'Cerró una figura', `${patron} (Sorteo #${id})`);
  res.json({ sorteo: computeStats(id) });
});

// "No, esperar más bingos" del aviso de cerrar figura: deja de preguntar hasta que se valide otro ganador de esa figura.
router.put('/:id/figuras/:patron/posponer-cierre', requireAuth, requireAdmin, (req, res) => {
  const { id, patron } = req.params;
  const info = db.prepare('UPDATE sorteo_patrones SET cierre_pospuesto = 1 WHERE sorteo_id = ? AND patron = ?').run(id, patron);
  if (!info.changes) return res.status(404).json({ error: 'Figura no encontrada en este sorteo' });
  req.app.get('io').to(`sorteo-${id}`).to('admins').emit('admin-sync', { sorteoId: Number(id), tipo: 'cierre-pospuesto', patron });
  res.json({ sorteo: computeStats(id) });
});

// Bloquea/desbloquea el panel manual 1-75 (evita marcar un número por error; solo canta el sorteador automático).
router.put('/:id/panel-bloqueado', requireAuth, requireAdmin, (req, res) => {
  const { id } = req.params;
  const bloqueado = !!req.body.bloqueado;
  const info = db.prepare('UPDATE sorteos SET panel_bloqueado = ? WHERE id = ?').run(bloqueado ? 1 : 0, id);
  if (!info.changes) return res.status(404).json({ error: 'Sorteo no encontrado' });
  req.app.get('io').to(`sorteo-${id}`).to('admins').emit('admin-sync', { sorteoId: Number(id), tipo: 'panel-bloqueado' });
  registrarLog(req, 'sorteos', bloqueado ? 'Bloqueó el panel de números' : 'Desbloqueó el panel de números', `Sorteo #${id}`);
  res.json({ sorteo: computeStats(id) });
});

// Reemplaza el conjunto de figuras "en juego" (todavía sin ganador) de un
// sorteo ya creado: permite agregar figuras nuevas, sacar las que sobren y
// cambiar montos/porcentajes, sin tocar las que ya tienen ganador registrado
// (esas quedan tal cual, como historial). Misma validación que al crear el
// sorteo: cada figura necesita %/monto válido, y en modo "porcentaje" la
// suma de TODAS las figuras (ganadas + las nuevas) debe dar 100.
router.put('/:id/figuras', requireAuth, requireAdmin, (req, res) => {
  const { id } = req.params;
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(id);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  const { figuras } = req.body;
  if (!Array.isArray(figuras)) return res.status(400).json({ error: 'Falta la lista de figuras' });

  const ganadasSet = new Set(db.prepare('SELECT DISTINCT patron FROM ganadores WHERE sorteo_id = ?').all(id).map((r) => r.patron));
  const ganadasRows = db.prepare('SELECT * FROM sorteo_patrones WHERE sorteo_id = ?').all(id).filter((r) => ganadasSet.has(r.patron));

  const patronesValidos = new Set(listPatterns().map((p) => p.key));
  const patronesCatalogo = new Map(listPatterns().map((p) => [p.key, p]));
  const patronesTotales = new Set([...figuras.map((f) => f.patron), ...ganadasRows.map((r) => r.patron)]);
  const vistos = new Set();
  // Un sorteo creado "sin montos" pasa a monto fijo en cuanto el admin le pone el premio a alguna figura.
  const pasaAMontoFijo = sorteo.modo_premio === 'sin_premio' && figuras.some((f) => typeof f.monto === 'number' && f.monto > 0);
  if (pasaAMontoFijo) sorteo.modo_premio = 'monto_fijo';
  for (const f of figuras) {
    if (!patronesValidos.has(f.patron)) return res.status(400).json({ error: `Patrón inválido: ${f.patron}` });
    if (ganadasSet.has(f.patron)) return res.status(400).json({ error: `"${f.patron}" ya tiene ganador, no se puede modificar` });
    if (vistos.has(f.patron)) return res.status(400).json({ error: `Figura repetida: ${f.patron}` });
    vistos.add(f.patron);
    if (sorteo.modo_premio === 'porcentaje' && (typeof f.porcentaje !== 'number' || f.porcentaje <= 0)) {
      return res.status(400).json({ error: 'Cada figura debe tener un % mayor a 0' });
    }
    if (sorteo.modo_premio === 'monto_fijo' && (typeof f.monto !== 'number' || f.monto <= 0)) {
      return res.status(400).json({ error: 'Cada figura debe tener un monto en Bs mayor a 0' });
    }
    const base = activaTrasDe(f.patron);
    if (base && !patronesTotales.has(base)) {
      return res.status(400).json({ error: `Para jugar "${patronesCatalogo.get(f.patron)?.label || f.patron}" primero debes elegir "${patronesCatalogo.get(base)?.label || base}"` });
    }
  }
  if (!figuras.length && !ganadasRows.length) {
    return res.status(400).json({ error: 'El sorteo debe tener al menos una figura' });
  }
  if (sorteo.modo_premio === 'porcentaje') {
    const sumaGanadas = ganadasRows.reduce((s, f) => s + f.porcentaje, 0);
    const sumaNuevas = figuras.reduce((s, f) => s + f.porcentaje, 0);
    const suma = +(sumaGanadas + sumaNuevas).toFixed(2);
    if (suma !== 100) {
      return res.status(400).json({ error: `El % de todas las figuras (incluidas las ya ganadas) debe sumar 100 (suma actual: ${suma})` });
    }
  }

  const tx = db.transaction(() => {
    const actuales = db.prepare('SELECT patron FROM sorteo_patrones WHERE sorteo_id = ?').all(id);
    const delStmt = db.prepare('DELETE FROM sorteo_patrones WHERE sorteo_id = ? AND patron = ?');
    actuales.forEach((r) => { if (!ganadasSet.has(r.patron)) delStmt.run(id, r.patron); });
    const insertFigura = db.prepare('INSERT INTO sorteo_patrones (sorteo_id, patron, porcentaje, monto, orden, activa_tras) VALUES (?, ?, ?, ?, ?, ?)');
    const ordenBase = ganadasRows.length;
    if (pasaAMontoFijo) db.prepare("UPDATE sorteos SET modo_premio = 'monto_fijo' WHERE id = ?").run(id);
    figuras.forEach((f, i) => insertFigura.run(id, f.patron, f.porcentaje || 0, f.monto != null ? f.monto : null, ordenBase + i, activaTrasDe(f.patron)));
  });
  tx();

  // Si el sorteo se había finalizado (ej. se habían quitado todas las
  // figuras) y ahora vuelve a tener alguna en juego, lo reabre.
  if (sorteo.estatus === 'finalizado' && figurasActivas(id).length) {
    db.prepare("UPDATE sorteos SET estatus = 'en_juego' WHERE id = ?").run(id);
  }

  const io = req.app.get('io');
  io.emit('sorteos-cambio', {});
  io.to(`sorteo-${id}`).emit('cartones-actualizados', { sorteoId: Number(id) });
  registrarLog(req, 'sorteos', 'Actualizó las figuras', `Sorteo #${id}`);
  res.json({ sorteo: computeStats(id) });
});

// Amplía o reduce la cantidad de cartas/combos a la venta de un sorteo ya
// creado. Ampliar genera cartones nuevos para los números agregados (mismo
// catálogo de plantillas que al crear el sorteo). Reducir solo se permite si
// ninguno de los cartones que quedarían fuera del rango ya fue apartado o
// vendido — para no borrarle un cartón a alguien que ya pagó o reservó.
router.put('/:id/rango', requireAuth, requireAdmin, (req, res) => {
  const { id } = req.params;
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(id);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  const nuevoHasta = parseInt(req.body.rango_hasta, 10);
  if (!Number.isFinite(nuevoHasta) || nuevoHasta < sorteo.rango_desde) {
    return res.status(400).json({ error: 'Rango inválido' });
  }
  if (nuevoHasta === sorteo.rango_hasta) {
    return res.json({ sorteo: computeStats(id) });
  }

  const rgRango = rangoRegalo(sorteo);
  if (rgRango) {
    // Con combos, los números de cartón de la venta (rango_hasta * tipo_venta) no pueden llegar a los cartones de regalo.
    if (sorteo.tipo_venta > 1 && rgRango.desde > sorteo.rango_hasta && nuevoHasta * sorteo.tipo_venta >= rgRango.desde) {
      return res.status(400).json({ error: `Con combos, los números de cartón de la venta llegarían a los cartones de regalo (desde el ${rgRango.desde}). Cambia primero el rango de regalo.` });
    }
    if (nuevoHasta >= rgRango.desde && rgRango.desde > sorteo.rango_hasta) {
      return res.status(400).json({ error: `El rango de venta no puede llegar a las cartas de regalo (${rgRango.desde} a ${rgRango.hasta}). Cambia primero el rango de regalo.` });
    }
    if (nuevoHasta < sorteo.rango_hasta && nuevoHasta >= rgRango.desde && nuevoHasta < rgRango.hasta && rgRango.hasta <= sorteo.rango_hasta) {
      return res.status(400).json({ error: `El rango de venta no puede cortar el rango de regalo (${rgRango.desde} a ${rgRango.hasta}).` });
    }
  }
  // Las cartas del rango de regalo nunca se cuentan ni se borran al reducir las cartas a la venta.
  const sinRegalo = rgRango ? `AND NOT (grupo BETWEEN ${rgRango.desde} AND ${rgRango.hasta})` : '';
  if (nuevoHasta > sorteo.rango_hasta) {
    try {
      const plantillas = obtenerPlantillas(sorteo.color, sorteo.tipo_venta, sorteo.rango_hasta + 1, nuevoHasta);
      const insertCard = db.prepare(
        `INSERT INTO cartones (numero, color, grid, sorteo_id, grupo, letra, estado, marcados)
         VALUES (?, ?, ?, ?, ?, ?, 'disponible', '[]')`
      );
      const tx = db.transaction((rows) => {
        rows.forEach((p) => insertCard.run(p.numero, sorteo.color, p.grid, id, p.carta, p.letra));
      });
      tx(plantillas);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
  } else {
    const noDisponibles = db
      .prepare(`SELECT COUNT(*) AS n FROM cartones WHERE sorteo_id = ? AND grupo > ? AND estado != 'disponible' ${sinRegalo}`)
      .get(id, nuevoHasta).n;
    if (noDisponibles > 0) {
      return res.status(400).json({ error: `No se puede reducir: hay ${noDisponibles} cartón(es) ya apartados o vendidos en las cartas que se quitarían.` });
    }
    db.prepare(`DELETE FROM cartones WHERE sorteo_id = ? AND grupo > ? ${sinRegalo}`).run(id, nuevoHasta);
  }

  db.prepare('UPDATE sorteos SET rango_hasta = ? WHERE id = ?').run(nuevoHasta, id);
  const io = req.app.get('io');
  io.emit('sorteos-cambio', {});
  io.to(`sorteo-${id}`).emit('cartones-actualizados', { sorteoId: Number(id) });
  registrarLog(req, 'sorteos', 'Cambió el rango de cartas', `Sorteo #${id}: hasta #${nuevoHasta}`);
  res.json({ sorteo: computeStats(id) });
});

// "Canta"/deshace un número del bombo (1-75) — lo que va marcando el admin a
// mano a medida que lo va sacando físicamente. Se guarda en orden de salida
// (no numérico) en sorteos.numeros_extraidos, así el historial de bolillas se
// puede mostrar tal cual salieron. Es TOGGLE: si el número ya estaba cantado,
// tocarlo de nuevo lo deshace (el admin se equivocó o se saltó una bolilla) —
// mismo patrón que el tablero de apoyo personal del jugador (marcar-numero en
// routes/cartones.js), pero acá es UNA sola lista compartida por sorteo, no
// una por jugador.
router.put('/:id/llamar-numero', requireAuth, requireAdmin, (req, res) => {
  const { id } = req.params;
  const numero = Number(req.body.numero);
  if (!Number.isInteger(numero) || numero < 1 || numero > 75) {
    return res.status(400).json({ error: 'Número inválido (debe ser 1-75)' });
  }
  const sorteo = db.prepare('SELECT numeros_extraidos, estatus, cantador_activo, sorteador_auto_estado, panel_bloqueado FROM sorteos WHERE id = ?').get(id);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  if (sorteo.estatus !== 'en_juego') {
    return res.status(400).json({ error: 'Iniciá el juego antes de empezar a cantar números.' });
  }
  if (!sorteo.cantador_activo) {
    return res.status(400).json({ error: 'El cantador de números está desactivado para este sorteo.' });
  }
  if (botEnModoPublicar()) {
    return res.status(403).json({ error: 'El panel está bloqueado porque el bot está en modo "Publicar en el grupo". Los números los canta el sorteador automático; para cantar a mano pon el bot en "Leer del grupo" (Configuración → Bot de WhatsApp).' });
  }
  if (sorteo.panel_bloqueado) {
    return res.status(400).json({ error: 'El panel está bloqueado. Desbloquealo para cantar a mano (o usá el sorteador automático).' });
  }
  if (sorteo.sorteador_auto_estado !== 'apagado') {
    return res.status(400).json({ error: 'El sorteador automático está activo para este sorteo. Pausalo o detenelo para cantar manualmente.' });
  }

  const lista = JSON.parse(sorteo.numeros_extraidos || '[]');
  const idx = lista.indexOf(numero);
  // Seguridad: por defecto un número que ya salió NO se puede quitar (igual que en Bingo Luciana). La admin puede apagar este
  // candado en Configuración → «No permitir deshacer bolillas ya cantadas» (por si cantó mal un número por el grupo); mientras
  // esté apagado, tocar de nuevo un número ya cantado lo quita. Cada vez que se quita queda anotado en el Registro de Actividad.
  if (idx !== -1) {
    if (bolillasBloqueadas()) {
      return res.status(400).json({ error: `El ${numero} ya salió y no se puede quitar. Para poder deshacer números apaga «No permitir deshacer bolillas ya cantadas» en Configuración.` });
    }
    lista.splice(idx, 1);
  } else {
    lista.push(numero);
  }
  // bola_actual = la última cantada (o null si se deshizo la única que había)
  // — columna que ya existía en el esquema, se mantiene en sync por si algo
  // más la llega a necesitar, aunque el frontend hoy se guía por el último
  // elemento de numeros_extraidos.
  const bolaActual = lista.length ? lista[lista.length - 1] : null;
  db.prepare('UPDATE sorteos SET numeros_extraidos = ?, bola_actual = ? WHERE id = ?').run(JSON.stringify(lista), bolaActual, id);

  const io = req.app.get('io');
  io.to(`sorteo-${id}`).emit('numeros-cantados', { sorteoId: Number(id), numerosExtraidos: lista });
  // Lo marcado en el panel se publica en el grupo de WhatsApp (modo 'publicar'
  // del bot, ver whatsappBot.js). Import acá adentro por el require circular
  // (whatsappBot.js importa agregarNumeroCantado de este archivo). Un fallo del
  // bot nunca debe romper el cantado del panel.
  try { require('../whatsappBot').publicarNumeroCantado(numero, { deshecho: idx !== -1 }); } catch (e) { console.error('[sorteos] no se pudo publicar en WhatsApp:', e.message); }
  // Solo al cantar (no al deshacer un error de tipeo): marca este número en
  // los cartones de quienes tengan el marcado automático activado. Import acá
  // adentro (no arriba del archivo) para evitar un require circular con
  // cartones.js, que a su vez importa varias funciones de este archivo.
  if (idx === -1) {
    const { marcarNumeroAutomatico } = require('./cartones');
    marcarNumeroAutomatico(Number(id), numero, io);
  } else {
    // Número anulado: se quita la marca que ya se había puesto y se retiran los bingos que dependían de él.
    const { revertirNumeroAnulado } = require('./cartones');
    revertirNumeroAnulado(Number(id), numero, io);
    registrarLog(req, 'sorteos', 'Quitó un número ya cantado', `${numero} (Sorteo #${id}, era la bola ${idx + 1} de ${lista.length + 1})`);
  }
  res.json({ ok: true, numerosExtraidos: lista });
});

// ---------- SORTEADOR AUTOMÁTICO (ver backend/sorteadorAuto.js) ----------
// Saca bolillas solo, a un ritmo aleatorio (configurable en Configuración → Sorteador,
// no acá: es una sola configuración global, ver /settings/sorteador-ritmo). Mientras
// esté 'corriendo' o 'pausado' (cualquier cosa menos 'apagado'), PUT /llamar-numero
// queda bloqueado para este sorteo -- es el sorteador automático el único dueño del
// bombo hasta que se detiene del todo.
router.post('/:id/sorteador-auto/iniciar', requireAuth, requireAdmin, (req, res) => {
  const resultado = require('../sorteadorAuto').iniciar(req.params.id, req.app.get('io'));
  if (resultado.error) return res.status(400).json(resultado);
  registrarLog(req, 'sorteos', 'Inició el sorteador automático', `Sorteo #${req.params.id}`);
  res.json({ sorteo: computeStats(req.params.id) });
});

router.post('/:id/sorteador-auto/pausar', requireAuth, requireAdmin, (req, res) => {
  const resultado = require('../sorteadorAuto').pausar(req.params.id, req.app.get('io'), 'manual');
  if (resultado.error) return res.status(400).json(resultado);
  registrarLog(req, 'sorteos', 'Pausó el sorteador automático', `Sorteo #${req.params.id}`);
  res.json({ sorteo: computeStats(req.params.id) });
});

router.post('/:id/sorteador-auto/reanudar', requireAuth, requireAdmin, (req, res) => {
  const resultado = require('../sorteadorAuto').reanudar(req.params.id, req.app.get('io'));
  if (resultado.error) return res.status(400).json(resultado);
  registrarLog(req, 'sorteos', 'Reanudó el sorteador automático', `Sorteo #${req.params.id}`);
  res.json({ sorteo: computeStats(req.params.id) });
});

router.post('/:id/sorteador-auto/detener', requireAuth, requireAdmin, (req, res) => {
  const resultado = require('../sorteadorAuto').detener(req.params.id, req.app.get('io'));
  if (resultado.error) return res.status(400).json(resultado);
  registrarLog(req, 'sorteos', 'Detuvo el sorteador automático', `Sorteo #${req.params.id}`);
  res.json({ sorteo: computeStats(req.params.id) });
});

// Variante "solo agregar" de lo de arriba, para el bot de WhatsApp
// (whatsappBot.js): a diferencia del botón manual (que hace toggle -- tocar
// de nuevo destoca), acá un número repetido no hace nada, para que un "42...
// 42, cuarenta y dos" cantado dos veces no lo destoque por accidente. No
// recibe sorteoId (el bot no lo sabe) -- siempre apunta al único sorteo
// 'en_juego' que puede haber activo a la vez.
// El bot corre si CUALQUIERA de los dos interruptores está prendido -- el
// cantador visual (tablero 1-75 del panel/jugador) o la voz anunciante --
// para que apagar uno no apague el otro: el admin puede querer solo la voz
// sin el tablero (o viceversa, como ya funcionaba antes de agregar la voz).
function agregarNumeroCantado(numero, io) {
  const sorteo = db
    .prepare(`SELECT id, numeros_extraidos FROM sorteos WHERE estatus = 'en_juego' AND (cantador_activo = 1 OR voz_anunciante_activo = 1)`)
    .get();
  if (!sorteo) return null;

  const lista = JSON.parse(sorteo.numeros_extraidos || '[]');
  if (lista.includes(numero)) return null;
  lista.push(numero);
  db.prepare('UPDATE sorteos SET numeros_extraidos = ?, bola_actual = ? WHERE id = ?').run(
    JSON.stringify(lista),
    numero,
    sorteo.id
  );
  io.to(`sorteo-${sorteo.id}`).emit('numeros-cantados', { sorteoId: sorteo.id, numerosExtraidos: lista });
  const { marcarNumeroAutomatico } = require('./cartones');
  marcarNumeroAutomatico(sorteo.id, numero, io);
  return sorteo.id;
}

// Prende/apaga el "Números Cantados" para este sorteo puntual (ej. el admin
// ya tiene su propio sorteador físico y no quiere usar el de la app). Con el
// cantador apagado, el jugador ni siquiera ve la sección (ver
// ConsultaCartonesPanel/sala de juego en el frontend).
router.put('/:id/cantador', requireAuth, requireAdmin, (req, res) => {
  const { id } = req.params;
  const activo = !!req.body.activo;
  const info = db.prepare('UPDATE sorteos SET cantador_activo = ? WHERE id = ?').run(activo ? 1 : 0, id);
  if (!info.changes) return res.status(404).json({ error: 'Sorteo no encontrado' });

  const io = req.app.get('io');
  io.to(`sorteo-${id}`).emit('numeros-cantados', { sorteoId: Number(id) });
  res.json({ ok: true, cantadorActivo: activo });
});

// Check "Permitir que los usuarios solo marquen los números que yo anuncio":
// con esto prendido (y el cantador activo) el servidor rechaza marcar un número
// que todavía no se cantó (ver noCantadoBloqueado en routes/cartones.js).
router.put('/:id/solo-cantados', requireAuth, requireAdmin, (req, res) => {
  const { id } = req.params;
  const activo = !!req.body.activo;
  const info = db.prepare('UPDATE sorteos SET solo_cantados = ? WHERE id = ?').run(activo ? 1 : 0, id);
  if (!info.changes) return res.status(404).json({ error: 'Sorteo no encontrado' });
  req.app.get('io').to(`sorteo-${id}`).emit('numeros-cantados', { sorteoId: Number(id) });
  registrarLog(req, 'sorteos', activo ? 'Activó "solo marcar lo cantado"' : 'Desactivó "solo marcar lo cantado"', `Sorteo #${id}`);
  res.json({ ok: true, soloCantados: activo });
});

// Prende/apaga el anuncio por voz para este sorteo -- independiente del
// cantador de arriba a propósito (ver agregarNumeroCantado): el admin puede
// querer la voz sin el tablero visual, o el tablero sin la voz.
router.put('/:id/voz-anunciante', requireAuth, requireAdmin, (req, res) => {
  const { id } = req.params;
  const activo = !!req.body.activo;
  const info = db.prepare('UPDATE sorteos SET voz_anunciante_activo = ? WHERE id = ?').run(activo ? 1 : 0, id);
  if (!info.changes) return res.status(404).json({ error: 'Sorteo no encontrado' });

  const io = req.app.get('io');
  io.to(`sorteo-${id}`).emit('numeros-cantados', { sorteoId: Number(id) });
  res.json({ ok: true, vozAnuncianteActiva: activo });
});

// Texto formateado para WhatsApp
router.get('/:id/vendidos-texto', requireAuth, requireAdmin, (req, res) => {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(req.params.id);
  if (!sorteo) return res.status(404).json({ error: 'No encontrado' });
  const cfg = getWhatsappLiveSettings();
  const todos = agruparPorConjunto(cartonesConDueno(req.params.id)).filter((g) => !g.disponible);
  // Los regalos no son ventas: van aparte, bajo su propio subtítulo, y solo los ya asignados.
  const conjuntos = todos.filter((g) => !g.esRegalo);
  const regalos = todos.filter((g) => g.esRegalo);
  let text = `*BINGO ${sorteo.color.toUpperCase()} - VENDIDOS*\nFecha: ${sorteo.fecha_hora}\n\n`;
  text += conjuntos.map((g) => `${etiquetaConjunto(g)} - ${g.nombre || 'N/A'}${g.pagado ? ` ${cfg.pagado_emoji}` : ''}`).join('\n');
  text += `\n\nTotal vendidos: ${conjuntos.length}`;
  if (regalos.length) {
    text += `\n\n${cfg.regalo_emoji} *CARTONES DE REGALO*\n`;
    text += regalos.map((g) => `${etiquetaConjunto(g)} - ${g.nombre || 'N/A'} ${cfg.regalo_emoji}`).join('\n');
  }
  res.json({ texto: text });
});

router.get('/:id/disponibles-texto', requireAuth, requireAdmin, (req, res) => {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(req.params.id);
  if (!sorteo) return res.status(404).json({ error: 'No encontrado' });
  const cfg = getWhatsappLiveSettings();
  const conjuntos = agruparPorConjunto(cartonesConDueno(req.params.id)).filter((g) => g.disponible);
  const total = conjuntos.length;
  const encabezado = cfg.disponibles_encabezado.replace(/\{color\}/gi, sorteo.color.toUpperCase());
  let text = `${encabezado}\n\n`;
  if (total) text += `*Quedan ${total} cartones libres:*\n\n`;
  text += total ? conjuntos.map((g) => etiquetaConjuntoEmoji(g)).join('\n') : 'No quedan cartones disponibles.';
  if (total) text += `\n\n${cfg.disponibles_pie}`;
  res.json({ texto: text.trim() });
});

// Lista completa (disponibles + apartados + pagados) con encabezado/pie configurables,
// lista para copiar y enviar al grupo de WhatsApp.
router.get('/:id/lista-texto', requireAuth, requireAdmin, (req, res) => {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(req.params.id);
  if (!sorteo) return res.status(404).json({ error: 'No encontrado' });
  const cfg = getWhatsappLiveSettings();
  const todos = agruparPorConjunto(cartonesConDueno(req.params.id));
  // Los regalos van aparte, bajo su propio subtítulo, y solo los ya asignados (los libres nunca salen: cartonesConDueno).
  const conjuntos = todos.filter((g) => !g.esRegalo);
  const regalos = todos.filter((g) => g.esRegalo);
  const linea = (g) => {
    const num = etiquetaConjuntoEmoji(g);
    if (g.disponible) return num;
    const marca = g.esRegalo ? ` ${cfg.regalo_emoji}` : g.pagado ? ` ${cfg.pagado_emoji}` : '';
    return `${num} ${g.nombre || ''}${marca}`;
  };
  let cuerpo = conjuntos.map(linea).join('\n');
  if (regalos.length) cuerpo += `\n\n${cfg.regalo_emoji} *CARTONES DE REGALO*\n${regalos.map(linea).join('\n')}`;
  const texto = [encabezadoEfectivo(sorteo), '', cuerpo, '', sorteo.pie_pagina].filter((s) => s !== undefined).join('\n').trim();
  res.json({ texto });
});

// Cartones apartados (vendido) que aún no han confirmado el pago — para recordarles.
router.get('/:id/pendientes-texto', requireAuth, requireAdmin, (req, res) => {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(req.params.id);
  if (!sorteo) return res.status(404).json({ error: 'No encontrado' });
  const cfg = getWhatsappLiveSettings();
  const conjuntos = agruparPorConjunto(cartonesConDueno(req.params.id)).filter((g) => !g.disponible && !g.pagado);
  const total = conjuntos.length;
  let texto = `${cfg.pendientes_encabezado}\n\n`;
  if (total) texto += `*Pendientes por pagar: ${total} cartones:*\n\n`;
  texto += total
    ? conjuntos.map((g) => `${etiquetaConjuntoEmoji(g)} ${(g.nombre || 'N/A').toUpperCase()} ${cfg.pendiente_emoji}`).join('\n')
    : 'No hay cartones pendientes de pago.';
  if (total) texto += `\n\n${cfg.pendientes_pie}`;
  res.json({ texto: texto.trim() });
});

// Datos crudos (sin formatear a texto) para armar la vista previa "WhatsApp
// Live" en el frontend — evita reimplementar acá numeroAEmojis/agrupación;
// el armado final (encabezado/pie/emoji configurables) se hace en el cliente,
// mirror de las rutas *-texto de arriba (mantener ambos lados en sync).
router.get('/:id/whatsapp-live-datos', requireAuth, requireAdmin, (req, res) => {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(req.params.id);
  if (!sorteo) return res.status(404).json({ error: 'No encontrado' });
  const conjuntos = agruparPorConjunto(cartonesConDueno(req.params.id)).map((g) => ({
    grupo: g.grupo,
    etiquetaEmoji: etiquetaConjuntoEmoji(g),
    nombre: g.nombre || null,
    disponible: g.disponible,
    pagado: g.pagado,
    esRegalo: g.esRegalo,
  }));
  res.json({
    sorteo: {
      id: sorteo.id,
      color: sorteo.color,
      fecha_hora: sorteo.fecha_hora,
      estatus: sorteo.estatus,
      // encabezado = texto MANUAL; encabezado_efectivo = el que de verdad sale en la lista
      encabezado: sorteo.encabezado,
      encabezado_auto: !!sorteo.encabezado_auto,
      encabezado_efectivo: encabezadoEfectivo(sorteo),
      pie_pagina: sorteo.pie_pagina,
    },
    conjuntos,
  });
});

// Libera en bloque todos los cartones apartados (vendido) sin pago confirmado
router.put('/:id/liberar-pendientes', requireAuth, requireAdmin, (req, res) => {
  const info = db
    .prepare(`UPDATE cartones SET estado = 'disponible', owner_id = NULL, marcados = '[]' WHERE sorteo_id = ? AND estado = 'vendido'`)
    .run(req.params.id);
  if (info.changes) req.app.get('io').to(`sorteo-${req.params.id}`).emit('cartones-actualizados', { sorteoId: Number(req.params.id) });
  if (info.changes) registrarLog(req, 'cartones', 'Liberó pendientes en bloque', `${info.changes} cartón(es) (Sorteo #${req.params.id})`);
  res.json({ ok: true, liberados: info.changes });
});

module.exports = { router, computeStats, figurasActivas, agregarNumeroCantado, activaTrasDe };
