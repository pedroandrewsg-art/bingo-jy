// salaActiva.js — qué sorteo tiene sus cartas jugables en la «Sala de Juego» de los jugadores.
// Es exclusivo: activar uno desactiva los demás (el jugador puede tener cartas de varios sorteos comprados, pero solo ve y
// juega las del sorteo que el administrador activó).
const db = require('./db');

function activarSala(sorteoId) {
  db.transaction(() => {
    db.prepare('UPDATE sorteos SET sala_activa = 0 WHERE id != ?').run(sorteoId);
    db.prepare('UPDATE sorteos SET sala_activa = 1 WHERE id = ?').run(sorteoId);
  })();
}

// Un sorteo nuevo entra a la sala solo si no hay otro sorteo abierto (activo, en juego o pausado) que ya la esté usando.
function salaInicialParaNuevo(idNuevo) {
  const otro = db.prepare("SELECT id FROM sorteos WHERE id != ? AND sala_activa = 1 AND estatus IN ('activo','en_juego','pausado') LIMIT 1").get(idNuevo);
  return otro ? 0 : 1;
}

// Minutos que tiene el jugador para pagar en este sorteo (el suyo, o el general de Configuración).
function minutosPagoDe(sorteoId) {
  const s = db.prepare('SELECT minutos_pago FROM sorteos WHERE id = ?').get(sorteoId);
  if (s && s.minutos_pago) return Math.max(1, Number(s.minutos_pago));
  const row = db.prepare("SELECT value FROM settings WHERE key = 'minutos_para_pagar'").get();
  return Math.max(1, parseInt(row && row.value, 10) || 5);
}

// Valida lo que manda el admin: vacío/0 = usar el general; si no, entero entre 1 minuto y 90 días.
function leerMinutosPago(v) {
  if (v === undefined) return { omitido: true };
  if (v === null || v === '' || Number(v) === 0) return { valor: null };
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 90 * 24 * 60) return { error: 'El tiempo para pagar debe estar entre 1 minuto y 90 días.' };
  return { valor: n };
}

module.exports = { activarSala, salaInicialParaNuevo, minutosPagoDe, leerMinutosPago };
