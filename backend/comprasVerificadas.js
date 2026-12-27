// comprasVerificadas.js — Cuando el admin pone como PAGADAS las cartas que un jugador había apartado desde el panel
// (por nombre o por números; no con el botón "Verificar" de un comprobante, que ya hace esto por su cuenta), la compra
// de ese jugador también queda VERIFICADA y se le avisa: le sale el aviso "¡Pago verificado!" (ver AvisosCompra en el
// frontend; se guarda 2 días por si no estaba conectado) y la ventana de pago que tenga abierta se cierra sola.
const db = require('./db');

// cartonIds: ids de los cartones que acaban de pasar a 'pagado' (todos del mismo jugador y sorteo).
// Una compra se marca verificada solo si ya no le queda ninguna carta apartada sin pagar.
function resolverComprasVerificadas(io, jugadorId, sorteoId, cartonIds) {
  if (!jugadorId || !cartonIds || !cartonIds.length) return [];
  const pagados = new Set(cartonIds);
  const ventas = db
    .prepare("SELECT * FROM ventas WHERE jugador_id = ? AND sorteo_id = ? AND estatus = 'completado' AND resolucion IS NULL")
    .all(jugadorId, sorteoId);
  const resueltas = [];
  for (const v of ventas) {
    let ids;
    try { ids = JSON.parse(v.cartones_ids || '[]'); } catch (e) { continue; }
    if (!ids.length || !ids.some((id) => pagados.has(id))) continue;
    const marcas = ids.map(() => '?').join(',');
    const sinPagar = db.prepare(`SELECT COUNT(*) c FROM cartones WHERE id IN (${marcas}) AND estado = 'vendido'`).get(...ids).c;
    if (sinPagar) continue; // todavía le quedan cartas de esta compra por pagar
    db.prepare("UPDATE ventas SET resolucion = 'verificada', aviso_visto = 0, resuelta_en = datetime('now') WHERE id = ?").run(v.id);
    const filas = db.prepare(`SELECT numero, grupo FROM cartones WHERE id IN (${marcas})`).all(...ids);
    const cartas = [...new Set(filas.map((c) => c.grupo ?? c.numero))].sort((a, b) => a - b);
    resueltas.push({ ventaId: v.id, cartas });
    if (io) io.emit('compra-resuelta', { ventaId: v.id, jugadorId, sorteoId: Number(sorteoId), resultado: 'verificada', cartas });
  }
  return resueltas;
}

module.exports = { resolverComprasVerificadas };
