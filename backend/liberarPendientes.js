// liberarPendientes.js — Libera automáticamente los cartones 'vendido'
// (apartados, pago sin verificar) cuyo tiempo de espera configurado (ver
// settings.liberacion_pendientes_minutos, editable desde Configuración →
// Cartones) ya venció, para que vuelvan a estar disponibles para otro
// jugador. '0' (default de fábrica) = desactivado, nunca libera solo.
//
// Corre en segundo plano cada CHEQUEO_MS -- no depende de que algún jugador
// tenga la app abierta ni de ningún cronjob externo. Reusa exactamente la
// misma limpieza que la liberación manual del admin (PUT /cartones/liberar):
// vuelve el cartón a 'disponible', limpia dueño/marcados y cualquier
// delegación activa.
const db = require('./db');

const CHEQUEO_MS = 30 * 1000;
const GRACIA_SEG = 120;

function getMinutos() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'liberacion_pendientes_minutos'").get();
  const n = Number(row?.value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const insertLog = db.prepare(
  `INSERT INTO logs_actividad (categoria, accion, detalle, usuario_id, usuario_nombre) VALUES (?, ?, ?, ?, ?)`
);

function liberarVencidos(io) {
  const minutos = getMinutos();
  if (!minutos) return;

  // `reservado_en IS NOT NULL` es a propósito: los 'vendido' de antes de
  // tener esta columna (ver migración en db.js) no tienen fecha de
  // referencia real, así que nunca se auto-liberan retroactivamente.
  const vencidos = db
    .prepare(
      `SELECT id, sorteo_id, numero, grupo, letra FROM cartones
       WHERE estado = 'vendido' AND reservado_en IS NOT NULL
         AND reservado_en <= datetime('now', '-' || ? || ' minutes')`
    )
    .all(minutos);
  if (!vencidos.length) return;

  const tx = db.transaction(() => {
    const stmt = db.prepare(
      `UPDATE cartones SET estado = 'disponible', owner_id = NULL, reservado_en = NULL, marcados = '[]' WHERE id = ?`
    );
    const stmtDelegado = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
    vencidos.forEach((c) => { stmt.run(c.id); stmtDelegado.run(c.id); });
  });
  tx();

  // Misma columna que usa el admin para identificar la carta en combos
  // (grupo) o el cartón suelto (numero) -- ver verificar-pago/liberar en
  // routes/cartones.js.
  const etiquetas = [...new Set(vencidos.map((c) => c.grupo ?? c.numero))];
  insertLog.run(
    'cartones',
    'Liberó cartón(es) automáticamente (tiempo agotado)',
    `#${etiquetas.join(', #')} (${minutos} min sin verificar)`,
    null,
    'Sistema'
  );

  const porSorteo = [...new Set(vencidos.map((c) => c.sorteo_id))];
  porSorteo.forEach((sorteoId) => {
    io.to(`sorteo-${sorteoId}`).emit('cartones-actualizados', { sorteoId: Number(sorteoId) });
  });
}

// Compras de jugadores (cartones con venta_id) que no adjuntaron el comprobante dentro de
// settings.minutos_para_pagar (5 por defecto): las cartas vuelven a estar disponibles y la
// compra queda 'cancelada'. Con comprobante adjunto reservado_en queda NULL -> nunca vencen.
function liberarSinComprobante(io) {
  const fila = db.prepare("SELECT value FROM settings WHERE key = 'minutos_para_pagar'").get();
  const minutosGeneral = Math.max(1, parseInt(fila && fila.value, 10) || 5);
  // Margen extra (GRACIA_SEG) sobre el tiempo que ve el jugador: si empezó a subir el comprobante justo antes de que
  // su reloj llegara a 0, la foto tarda en llegar al servidor (datos lentos) y no se le deben soltar las cartas a otra
  // persona mientras tanto. Cada sorteo puede tener su propio tiempo para pagar (sorteos.minutos_pago); si no, el general.
  const vencidos = db
    .prepare(
      `SELECT c.id, c.sorteo_id, c.numero, c.grupo, c.venta_id, c.owner_id FROM cartones c JOIN sorteos s ON s.id = c.sorteo_id
       WHERE c.estado = 'vendido' AND c.venta_id IS NOT NULL AND c.reservado_en IS NOT NULL
         AND c.reservado_en <= datetime('now', '-' || (COALESCE(s.minutos_pago, ?) * 60 + ?) || ' seconds')`
    )
    .all(minutosGeneral, GRACIA_SEG);
  if (!vencidos.length) return;
  db.transaction(() => {
    const lib = db.prepare("UPDATE cartones SET estado = 'disponible', owner_id = NULL, reservado_en = NULL, venta_id = NULL, es_regalo = 0, marcados = '[]' WHERE id = ?");
    const delegados = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
    vencidos.forEach((c) => { delegados.run(c.id); lib.run(c.id); });
    [...new Set(vencidos.map((c) => c.venta_id))].forEach((vid) => {
      db.prepare("UPDATE ventas SET estatus = 'cancelado', resolucion = 'vencida', aviso_visto = 0, resuelta_en = datetime('now') WHERE id = ? AND comprobante IS NULL").run(vid);
    });
  })();
  insertLog.run('cartones', 'Liberó cartón(es) automáticamente (no pagaron a tiempo)',
    `#${[...new Set(vencidos.map((c) => c.grupo ?? c.numero))].join(', #')} (sin comprobante a tiempo)`, null, 'Sistema');
  [...new Set(vencidos.map((c) => c.sorteo_id))].forEach((sorteoId) => {
    io.to(`sorteo-${sorteoId}`).emit('cartones-actualizados', { sorteoId: Number(sorteoId) });
  });
  io.emit('sorteos-cambio', {});
  [...new Set(vencidos.map((c) => c.owner_id).filter(Boolean))].forEach((jid) => io.emit('compra-resuelta', { jugadorId: jid, resultado: 'vencida' }));
}

function iniciarLiberadorPendientes(io) {
  liberarVencidos(io);
  liberarSinComprobante(io);
  setInterval(() => {
    try { liberarVencidos(io); } catch (err) { console.error('[liberarPendientes] error:', err); }
    try { liberarSinComprobante(io); } catch (err) { console.error('[liberarPendientes] error (sin comprobante):', err); }
  }, 10 * 1000);
}

module.exports = { iniciarLiberadorPendientes, liberarSinComprobante };
