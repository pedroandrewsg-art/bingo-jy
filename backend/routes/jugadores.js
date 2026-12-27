// routes/jugadores.js — Listado admin de jugadores (sesiones temporales)
const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../authMiddleware');
const { registrarLog } = require('../logActividad');
const { coincide, buscarPorNombre } = require('../nombres');
const { normalizarTelefono, telefonoValido } = require('../telefonos');

const router = express.Router();

function withStats(j) {
  const activos = db.prepare("SELECT COUNT(*) c FROM cartones WHERE owner_id = ? AND estado IN ('vendido','pagado')").get(j.id).c;
  const totalComprado = db
    .prepare("SELECT COALESCE(SUM(monto),0) s FROM ventas WHERE jugador_id = ? AND estatus='completado'")
    .get(j.id).s;
  return { ...j, cartones_activos: activos, total_comprado: totalComprado };
}

router.get('/', requireAuth, requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim();
  let rows = db.prepare('SELECT * FROM jugadores ORDER BY id DESC').all();
  // Por nombre sin acentos ni mayúsculas ("maria" encuentra "María") o por WhatsApp.
  if (q) rows = rows.filter((j) => coincide(q, j.nombre) || (j.whatsapp && j.whatsapp.includes(q)));
  res.json({ jugadores: rows.slice(0, 300).map(withStats) });
});

// El admin registra a mano a quien todavía no entró por su cuenta (para poder
// apartarle cartas). El WhatsApp identifica a la persona, igual que en
// /auth/jugador: si ya existe ese número se reutiliza el registro (con
// `existente: true`) en vez de duplicarlo, y NO se pisa su nombre.
router.post('/', requireAuth, requireAdmin, (req, res) => {
  const nombre = String(req.body.nombre || '').trim();
  const whatsapp = String(req.body.whatsapp || '').trim();
  if (!nombre) return res.status(400).json({ error: 'Escribe el nombre' });
  // El WhatsApp es opcional: la persona se identifica por su nombre.
  if (whatsapp && !/^\d{10,15}$/.test(whatsapp)) return res.status(400).json({ error: 'El WhatsApp debe tener entre 10 y 15 dígitos, solo números (con el código del país si no es de Venezuela)' });
  const previo = (whatsapp && db.prepare('SELECT * FROM jugadores WHERE whatsapp = ?').get(whatsapp)) || buscarPorNombre(nombre).exactos[0];
  if (previo) return res.json({ jugador: withStats(previo), existente: true });
  const info = db.prepare('INSERT INTO jugadores (nombre, whatsapp) VALUES (?, ?)').run(nombre, whatsapp);
  const jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(info.lastInsertRowid);
  registrarLog(req, 'cartones', 'Registró un jugador', `${nombre} (${whatsapp})`);
  res.json({ jugador: withStats(jugador), existente: false });
});

// Cambia el nombre de una persona (corregir un error de tipeo, un apellido...). El nombre es lo que identifica
// a la persona al apartar cartas, así que no se permite repetir el de otra. Los cartones, compras y premios
// siguen ligados a la misma persona (van por id); el historial guarda copia del nombre y también se actualiza.
// También se puede mandar `whatsapp` (y `pais`, el código telefónico, 58 por defecto) para ponerle o cambiarle el número a
// una persona registrada sin teléfono; vacío lo borra. El número identifica a la persona al entrar, así que no se
// permite repetir el de otra. Se puede mandar solo el nombre, solo el WhatsApp, o los dos.
router.put('/:id', requireAuth, requireAdmin, (req, res) => {
  const jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(req.params.id);
  if (!jugador) return res.status(404).json({ error: 'Jugador no encontrado' });
  const body = req.body || {};
  if (body.nombre === undefined && body.whatsapp === undefined) return res.status(400).json({ error: 'No hay nada que cambiar' });

  if (body.whatsapp !== undefined) {
    const cod = String(body.pais || '58').replace(/\D/g, '').slice(0, 3) || '58';
    const crudo = String(body.whatsapp || '').trim();
    let whatsapp = '';
    if (crudo) {
      whatsapp = normalizarTelefono(crudo, cod);
      if (!whatsapp || !telefonoValido(whatsapp, cod)) {
        return res.status(400).json({ error: cod === '58' ? 'Revisa el número de WhatsApp: debe tener 11 dígitos, por ejemplo 04121234567' : 'Revisa el número de WhatsApp: escríbelo sin el código del país y con todos sus dígitos' });
      }
      const otroNum = db.prepare('SELECT nombre FROM jugadores WHERE whatsapp = ? AND id != ?').get(whatsapp, jugador.id);
      if (otroNum) return res.status(409).json({ error: `Ese número ya pertenece a "${otroNum.nombre}"` });
    }
    if (whatsapp !== (jugador.whatsapp || '')) {
      db.prepare('UPDATE jugadores SET whatsapp = ? WHERE id = ?').run(whatsapp, jugador.id);
      registrarLog(req, 'cartones', whatsapp ? (jugador.whatsapp ? 'Cambió el WhatsApp de un jugador' : 'Añadió el WhatsApp a un jugador') : 'Quitó el WhatsApp de un jugador', `${jugador.nombre}${whatsapp ? ` → ${whatsapp}` : ''}`);
    }
    if (body.nombre === undefined) return res.json({ jugador: withStats(db.prepare('SELECT * FROM jugadores WHERE id = ?').get(jugador.id)) });
  }

  const nombre = String(body.nombre || '').replace(/\s+/g, ' ').trim();
  if (nombre.length < 2) return res.status(400).json({ error: 'Escribe el nombre' });
  if (nombre.length > 80) return res.status(400).json({ error: 'El nombre es demasiado largo' });
  const otro = buscarPorNombre(nombre).exactos.find((j) => j.id !== jugador.id);
  if (otro) return res.status(409).json({ error: `Ya existe otra persona con el nombre "${otro.nombre}"` });
  if (nombre !== jugador.nombre) {
    db.transaction(() => {
      db.prepare('UPDATE jugadores SET nombre = ? WHERE id = ?').run(nombre, jugador.id);
      try { db.prepare('UPDATE historial_participantes SET nombre = ? WHERE jugador_id = ?').run(nombre, jugador.id); } catch (e) { /* la tabla del historial puede no existir todavía */ }
    })();
    registrarLog(req, 'cartones', 'Editó el nombre de un jugador', `"${jugador.nombre}" → "${nombre}"`);
    const io = req.app.get('io');
    if (io) io.emit('sorteos-cambio', {});
  }
  res.json({ jugador: withStats(db.prepare('SELECT * FROM jugadores WHERE id = ?').get(jugador.id)) });
});

// No se puede borrar un jugador que ya tiene cartones o historial real (compras,
// premios, tablero marcado): la base lo bloquea con una FK constraint (ventas/
// ganadores/tablero_marcas apuntan a jugadores sin CASCADE ni SET NULL, a
// propósito -- ese historial no debería poder desaparecer por accidente al
// borrar el registro de sesión de alguien). Antes esto tiraba un 500 crudo
// (SqliteError: FOREIGN KEY constraint failed) sin ningún aviso legible.
router.delete('/:id', requireAuth, requireAdmin, (req, res) => {
  const jugador = db.prepare('SELECT nombre FROM jugadores WHERE id = ?').get(req.params.id);
  if (!jugador) return res.status(404).json({ error: 'Jugador no encontrado' });
  const tieneActividad =
    db.prepare('SELECT 1 FROM cartones WHERE owner_id = ? LIMIT 1').get(req.params.id) ||
    db.prepare('SELECT 1 FROM ventas WHERE jugador_id = ? LIMIT 1').get(req.params.id) ||
    db.prepare('SELECT 1 FROM ganadores WHERE jugador_id = ? LIMIT 1').get(req.params.id) ||
    db.prepare('SELECT 1 FROM tablero_marcas WHERE jugador_id = ? LIMIT 1').get(req.params.id);
  if (tieneActividad) {
    return res.status(400).json({ error: 'No se puede eliminar: este jugador tiene cartones, compras o historial de premios. Solo se pueden eliminar jugadores sin actividad.' });
  }
  db.prepare('DELETE FROM jugadores WHERE id = ?').run(req.params.id);
  registrarLog(req, 'cartones', 'Eliminó un jugador', jugador.nombre);
  res.json({ ok: true });
});

module.exports = router;
