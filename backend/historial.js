// historial.js — Historial de sorteos jugados, con sus participantes.
//
// Cuando un sorteo se FINALIZA (o antes de BORRARLO si ya se jugó) se guarda una copia
// ("foto") de cómo quedó: datos del sorteo, quién participó (cartas, cartones, regalos, lo que
// pagó, lo que ganó) y los ganadores por figura. La copia vive en tablas propias
// (historial_sorteos / historial_participantes), así que sigue disponible aunque el sorteo
// se elimine, se reinicie o sus cartones se liberen. Guardar es idempotente: reemplaza la
// copia anterior del mismo sorteo.
const db = require('./db');
const { getPatternDef } = require('./patterns');

db.exec(`
CREATE TABLE IF NOT EXISTS historial_sorteos (
  sorteo_id INTEGER PRIMARY KEY,
  nombre TEXT,
  fecha_hora TEXT,
  mes TEXT,                -- YYYY-MM de la fecha del sorteo (para filtrar por mes)
  color TEXT,
  tipo_venta INTEGER,
  costo REAL,
  estatus TEXT,            -- estatus al momento de guardar (normalmente 'finalizado')
  participantes INTEGER NOT NULL DEFAULT 0,
  cartas INTEGER NOT NULL DEFAULT 0,
  cartones INTEGER NOT NULL DEFAULT 0,
  recaudado REAL NOT NULL DEFAULT 0,
  figuras TEXT,            -- JSON: [{ patron, label, premio, ganadores: [nombre] }]
  guardado_en TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_historial_sorteos_mes ON historial_sorteos(mes);
CREATE TABLE IF NOT EXISTS historial_participantes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sorteo_id INTEGER NOT NULL,
  jugador_id INTEGER,
  nombre TEXT NOT NULL,
  whatsapp TEXT,
  cartas INTEGER NOT NULL DEFAULT 0,      -- cartas (un combo cuenta 1)
  cartones INTEGER NOT NULL DEFAULT 0,    -- cartones físicos jugados
  pagadas INTEGER NOT NULL DEFAULT 0,     -- cartas pagadas
  regalo INTEGER NOT NULL DEFAULT 0,      -- cartas recibidas de regalo
  monto REAL NOT NULL DEFAULT 0,          -- lo que pagó en este sorteo
  premios REAL NOT NULL DEFAULT 0,        -- lo que ganó en este sorteo
  ganadas TEXT                            -- JSON: [{ patron, label, premio }]
);
CREATE INDEX IF NOT EXISTS idx_historial_part_sorteo ON historial_participantes(sorteo_id);
CREATE INDEX IF NOT EXISTS idx_historial_part_jugador ON historial_participantes(jugador_id);
`);
// "Cartones" cuenta cartas (un combo de 4 vale 1), también en las copias ya guardadas.
db.exec('UPDATE historial_participantes SET cartones = cartas WHERE cartones != cartas; UPDATE historial_sorteos SET cartones = cartas WHERE cartones != cartas;');

// ¿Vale la pena guardar este sorteo? Solo si realmente se jugó o tuvo participantes.
function sorteoJugado(sorteo) {
  if (!sorteo) return false;
  if (sorteo.estatus === 'finalizado') return true;
  const tieneGanadores = db.prepare('SELECT 1 FROM ganadores WHERE sorteo_id = ? LIMIT 1').get(sorteo.id);
  let cantados = [];
  try { cantados = JSON.parse(sorteo.numeros_extraidos || '[]'); } catch (e) { cantados = []; }
  return !!tieneGanadores || cantados.length > 0;
}

function guardarHistorial(sorteoId, { forzar = false } = {}) {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteoId);
  if (!sorteo) return false;
  if (!forzar && !sorteoJugado(sorteo)) return false;

  const filas = db
    .prepare(
      `SELECT c.owner_id, c.grupo, c.estado, c.es_regalo, j.nombre, j.whatsapp
       FROM cartones c JOIN jugadores j ON j.id = c.owner_id
       WHERE c.sorteo_id = ? AND c.estado IN ('vendido','pagado')`
    )
    .all(sorteoId);
  const porJugador = new Map();
  filas.forEach((f) => {
    if (!porJugador.has(f.owner_id)) porJugador.set(f.owner_id, { nombre: f.nombre, whatsapp: f.whatsapp || '', cartas: new Set(), cartones: 0, pagadas: new Set(), regalo: new Set() });
    const p = porJugador.get(f.owner_id);
    p.cartas.add(f.grupo);
    if (f.es_regalo > 0) p.regalo.add(f.grupo);
    else if (f.estado === 'pagado') p.pagadas.add(f.grupo);
  });

  const pagos = new Map(
    db.prepare("SELECT jugador_id, COALESCE(SUM(monto),0) m FROM ventas WHERE sorteo_id = ? AND estatus = 'completado' AND monto > 0 GROUP BY jugador_id").all(sorteoId).map((r) => [r.jugador_id, r.m])
  );
  const ganadores = db
    .prepare('SELECT g.jugador_id, g.patron, g.premio, j.nombre FROM ganadores g LEFT JOIN jugadores j ON j.id = g.jugador_id WHERE g.sorteo_id = ? ORDER BY g.id ASC')
    .all(sorteoId);
  const ganadasPorJugador = new Map();
  const figuras = new Map();
  ganadores.forEach((g) => {
    const label = (getPatternDef(g.patron) && getPatternDef(g.patron).label) || g.patron;
    if (!ganadasPorJugador.has(g.jugador_id)) ganadasPorJugador.set(g.jugador_id, []);
    ganadasPorJugador.get(g.jugador_id).push({ patron: g.patron, label, premio: g.premio || 0 });
    if (!figuras.has(g.patron)) figuras.set(g.patron, { patron: g.patron, label, premio: g.premio || 0, ganadores: [] });
    figuras.get(g.patron).ganadores.push(g.nombre || 'N/A');
  });
  // Figuras del sorteo sin ganador también quedan registradas (se jugaron o se saltaron).
  db.prepare('SELECT patron FROM sorteo_patrones WHERE sorteo_id = ? ORDER BY orden ASC, id ASC').all(sorteoId).forEach((r) => {
    if (!figuras.has(r.patron)) figuras.set(r.patron, { patron: r.patron, label: (getPatternDef(r.patron) && getPatternDef(r.patron).label) || r.patron, premio: 0, ganadores: [] });
  });

  const participantes = [...porJugador.entries()].map(([jid, p]) => {
    const ganadas = ganadasPorJugador.get(jid) || [];
    return {
      jugador_id: jid, nombre: p.nombre, whatsapp: p.whatsapp, cartas: p.cartas.size, cartones: p.cartas.size, // "cartones" cuenta cartas: un combo de 4 vale 1
      pagadas: p.pagadas.size, regalo: p.regalo.size, monto: +(pagos.get(jid) || 0).toFixed(2),
      premios: +ganadas.reduce((s, g) => s + g.premio, 0).toFixed(2), ganadas,
    };
  });
  const recaudado = +participantes.reduce((s, p) => s + p.monto, 0).toFixed(2);

  db.transaction(() => {
    db.prepare('DELETE FROM historial_participantes WHERE sorteo_id = ?').run(sorteoId);
    db.prepare('DELETE FROM historial_sorteos WHERE sorteo_id = ?').run(sorteoId);
    db.prepare(
      `INSERT INTO historial_sorteos (sorteo_id, nombre, fecha_hora, mes, color, tipo_venta, costo, estatus, participantes, cartas, cartones, recaudado, figuras)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      sorteoId, sorteo.nombre || '', sorteo.fecha_hora, String(sorteo.fecha_hora || '').slice(0, 7), sorteo.color, sorteo.tipo_venta, sorteo.costo,
      sorteo.estatus, participantes.length, participantes.reduce((s, p) => s + p.cartas, 0), participantes.reduce((s, p) => s + p.cartones, 0),
      recaudado, JSON.stringify([...figuras.values()])
    );
    const ins = db.prepare(
      `INSERT INTO historial_participantes (sorteo_id, jugador_id, nombre, whatsapp, cartas, cartones, pagadas, regalo, monto, premios, ganadas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    participantes.forEach((p) => ins.run(sorteoId, p.jugador_id, p.nombre, p.whatsapp, p.cartas, p.cartones, p.pagadas, p.regalo, p.monto, p.premios, JSON.stringify(p.ganadas)));
  })();
  return true;
}

// Red de seguridad: guarda los sorteos finalizados que todavía no tienen copia (los de antes de
// existir el historial, o los que se finalizaron por una vía que no avisó).
function sincronizarHistorial() {
  let n = 0;
  db.prepare("SELECT id FROM sorteos WHERE estatus = 'finalizado' AND id NOT IN (SELECT sorteo_id FROM historial_sorteos)").all().forEach((s) => {
    try { if (guardarHistorial(s.id)) n++; } catch (e) { console.error('[historial] no se pudo guardar el sorteo', s.id, e.message); }
  });
  return n;
}

// Al consultar el historial: guarda los finalizados que falten y actualiza la copia de los que
// siguen existiendo (por si después de finalizar se confirmó un pago o se entregó un regalo).
function refrescar() {
  sincronizarHistorial();
  db.prepare("SELECT s.id FROM sorteos s JOIN historial_sorteos h ON h.sorteo_id = s.id WHERE s.estatus = 'finalizado'").all().forEach((r) => {
    try { guardarHistorial(r.id); } catch (e) { console.error('[historial] no se pudo refrescar', r.id, e.message); }
  });
}

// Guarda sin romper nunca la operación que lo llama (finalizar, borrar...).
function guardarHistorialSeguro(sorteoId) {
  try { return guardarHistorial(sorteoId); } catch (e) { console.error('[historial] error al guardar:', e.message); return false; }
}

module.exports = { guardarHistorial, guardarHistorialSeguro, sincronizarHistorial, refrescar };
