// sockets/index.js — Salas de sorteo en tiempo real (WebSockets)
//
// El sorteador automático interno se eliminó: el organizador ahora usa un
// sorteador externo, y los jugadores marcan sus propios cartones a mano
// (ver routes/cartones.js, que dispara los reclamos de bingo y emite
// 'bingo-ganador'/'bingo-reclamo' a esta misma sala). Este módulo solo
// mantiene las salas por sorteo y dos acciones del administrador: iniciar el
// juego (cierra la venta de cartones) y reiniciar (borra marcas/ganadores/
// reclamos para repetir el mismo sorteo).
const jwt = require('jsonwebtoken');
const db = require('../db');
const { SECRET } = require('../authMiddleware');

// Se pueden vender cartones de varios sorteos a la vez, pero solo uno puede
// estar EN JUEGO en un momento dado -- el bot de WhatsApp que canta números
// (agregarNumeroCantado, ver routes/sorteos.js) no recibe el sorteoId, busca
// "el" sorteo en_juego a ciegas, y con dos activos a la vez quedaría
// ambiguo. Devuelve { error } o { ok: true } para que el admin vea por qué
// se bloqueó (antes este evento no devolvía nada).
function iniciarJuego(sorteoId, io) {
  const otroEnJuego = db.prepare("SELECT id, color, nombre FROM sorteos WHERE estatus = 'en_juego' AND id != ?").get(sorteoId);
  if (otroEnJuego) {
    const etiqueta = otroEnJuego.nombre || `#${otroEnJuego.id} · ${otroEnJuego.color}`;
    return { error: `Ya hay un sorteo en juego (${etiqueta}). Pausalo o finalizalo antes de iniciar este.` };
  }
  db.prepare(`UPDATE sorteos SET estatus = 'en_juego' WHERE id = ?`).run(sorteoId);
  require('../salaActiva').activarSala(sorteoId); // el sorteo que se juega es el de la sala de juego de los jugadores
  io.to(`sorteo-${sorteoId}`).emit('sorteo-iniciado', { sorteoId });
  io.emit('sorteos-cambio', {});
  return { ok: true };
}

// Seguridad: un sorteo con números cantados o ganadores no se puede reiniciar (borraría las bolillas que salieron
// y los bingos). Solo se permite mientras todavía no salió ningún número.
function reiniciarSorteo(sorteoId, io, forzar = false) {
  const s0 = db.prepare('SELECT numeros_extraidos FROM sorteos WHERE id = ?').get(sorteoId);
  if (!s0) return { error: 'Sorteo no encontrado' };
  const nGan = db.prepare('SELECT COUNT(*) c FROM ganadores WHERE sorteo_id = ?').get(sorteoId).c;
  const nNum = JSON.parse(s0.numeros_extraidos || '[]').length;
  // Un sorteo ya jugado (con números cantados o ganadores) solo se reinicia con confirmación explícita (forzar): el panel pide escribir
  // REINICIAR. Queda registrado en la actividad con cuántos números y ganadores se borraron.
  if ((nNum || nGan) && !forzar) return { error: 'Este sorteo ya tiene números cantados: para reiniciarlo hay que confirmarlo escribiendo REINICIAR.' };
  if (nNum || nGan) {
    try {
      require('../logActividad').registrarLog({ user: { id: null, username: 'Administrador' } }, 'sorteos', 'Reinició un sorteo ya jugado',
        `Sorteo #${sorteoId}: se borraron ${nNum} número(s) cantado(s) y ${nGan} ganador(es)`);
    } catch (e) { /* solo informativo */ }
  }
  db.prepare(`UPDATE cartones SET marcados = '[]' WHERE sorteo_id = ?`).run(sorteoId);
  db.prepare(`UPDATE tablero_marcas SET numeros = '[]' WHERE sorteo_id = ?`).run(sorteoId);
  db.prepare('DELETE FROM ganadores WHERE sorteo_id = ?').run(sorteoId);
  db.prepare('DELETE FROM reclamos WHERE sorteo_id = ?').run(sorteoId);
  db.prepare(
    `UPDATE sorteos SET numeros_extraidos = '[]', bola_actual = NULL, estatus = 'activo', ganador_id = NULL, sorteador_auto_estado = 'apagado', chupi_resultado = NULL WHERE id = ?`
  ).run(sorteoId);
  io.to(`sorteo-${sorteoId}`).emit('sorteo-reiniciado', { sorteoId });
  io.emit('sorteos-cambio', {});
  return { ok: true };
}

// Estos eventos de socket antes no pedían sesión: cualquiera conectado podía mandarlos. Ahora exigen el token de admin.
function esAdmin(token) {
  try { return jwt.verify(token, SECRET).role === 'admin'; } catch (e) { return false; }
}

function attachSockets(io) {
  io.on('connection', (socket) => {
    socket.on('join-sorteo', ({ sorteoId }) => {
      socket.join(`sorteo-${sorteoId}`);
    });
    // Sala de TODAS las sesiones de admin (otro celular, otra pestaña, pantalla completa): reciben los reclamos de
    // bingo y los cambios de figura/panel aunque no tengan abierto el panel de ese sorteo.
    socket.on('admin-join', ({ token } = {}) => {
      try {
        const p = jwt.verify(token, SECRET);
        if (p && p.role === 'admin') socket.join('admins');
      } catch (e) { /* token inválido: no entra */ }
    });
    socket.on('leave-sorteo', ({ sorteoId }) => {
      socket.leave(`sorteo-${sorteoId}`);
    });
    socket.on('admin:iniciar-sorteo', ({ sorteoId, token } = {}, cb) => {
      const resultado = esAdmin(token) ? iniciarJuego(sorteoId, io) : { error: 'Sesión de administrador inválida. Vuelve a iniciar sesión.' };
      if (typeof cb === 'function') cb(resultado);
    });
    socket.on('admin:reiniciar-sorteo', ({ sorteoId, token, forzar } = {}, cb) => {
      const resultado = esAdmin(token) ? reiniciarSorteo(sorteoId, io, forzar === true) : { error: 'Sesión de administrador inválida. Vuelve a iniciar sesión.' };
      if (typeof cb === 'function') cb(resultado);
    });
  });
}

module.exports = { attachSockets };
