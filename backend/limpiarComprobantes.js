// limpiarComprobantes.js — Los comprobantes de pago se guardan SOLO 1 DÍA: pasadas 24 horas de
// que el admin aprobó o rechazó el pago, se borra el archivo (R2 en producción, disco en local)
// y la compra pierde el enlace. Si una compra con comprobante dejó de estar pendiente por otra
// vía (el admin liberó las cartas a mano), se cuentan 24 h desde que se subió. Un comprobante
// que todavía espera la decisión del admin NO se borra.
const fs = require('fs');
const path = require('path');
const db = require('./db');

const HORAS = 24;
const CADA_MS = 60 * 60 * 1000; // revisa cada hora (y al arrancar)

async function borrarArchivo(url) {
  const nombre = path.basename(String(url || ''));
  if (!nombre) return;
  if (process.env.R2_ENDPOINT && process.env.R2_BUCKET) {
    const { r2, BUCKET, DeleteObjectCommand } = require('./r2');
    await r2.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: `comprobantes/${nombre}` }));
  }
  const local = path.join(process.env.DATA_DIR || __dirname, 'uploads', 'comprobantes', nombre);
  try { fs.unlinkSync(local); } catch (e) { /* no estaba en disco */ }
}

async function limpiarComprobantes() {
  const candidatas = db
    .prepare(
      `SELECT * FROM ventas WHERE comprobante IS NOT NULL AND (
         (resuelta_en IS NOT NULL AND resuelta_en <= datetime('now', '-${HORAS} hours'))
         OR (resuelta_en IS NULL AND comprobante_en <= datetime('now', '-${HORAS} hours'))
       )`
    )
    .all();
  let borrados = 0;
  for (const v of candidatas) {
    if (!v.resuelta_en) {
      // Sin resolución registrada: solo se borra si la compra ya no está pendiente de verificar.
      const ids = JSON.parse(v.cartones_ids || '[]');
      const pendientes = ids.length
        ? db.prepare(`SELECT COUNT(*) c FROM cartones WHERE id IN (${ids.map(() => '?').join(',')}) AND estado = 'vendido' AND owner_id = ?`).get(...ids, v.jugador_id).c
        : 0;
      if (pendientes) continue;
    }
    try {
      await borrarArchivo(v.comprobante);
      db.prepare('UPDATE ventas SET comprobante = NULL WHERE id = ?').run(v.id);
      borrados++;
    } catch (e) {
      console.error('[comprobantes] no se pudo borrar', v.comprobante, e.message);
    }
  }
  if (borrados) console.log(`[comprobantes] ${borrados} comprobante(s) borrado(s) (más de ${HORAS} h)`);
  return borrados;
}

function iniciarLimpiezaComprobantes() {
  limpiarComprobantes().catch((e) => console.error('[comprobantes] error:', e.message));
  setInterval(() => limpiarComprobantes().catch((e) => console.error('[comprobantes] error:', e.message)), CADA_MS);
}

module.exports = { iniciarLimpiezaComprobantes, limpiarComprobantes };
