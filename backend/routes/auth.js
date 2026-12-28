// routes/auth.js
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { buscarPorNombre, elegirPorNombre } = require('../nombres');
const { SECRET, requireAuth, requireAdmin } = require('../authMiddleware');
const { registrarLog } = require('../logActividad');

const router = express.Router();

// ---------- LOGIN ADMINISTRADOR (usuario + contraseña) ----------
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  // Sin esto, un pedido sin body/username (ej. un bot probando el endpoint a
  // ciegas) llega a db.prepare(...).get(undefined) — better-sqlite3 no puede
  // bindear `undefined` y tira "RangeError: Too few parameter values were
  // provided" SIN capturar, lo que tumba TODO el proceso (no solo este
  // request) y con eso PM2 lo reinicia en loop indefinidamente.
  if (!username || !password) {
    return res.status(400).json({ error: 'Usuario y contraseña son obligatorios' });
  }
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user) {
    registrarLog({ user: { id: null, username } }, 'login', 'Inicio de sesión fallido', 'Usuario no existe');
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) {
    registrarLog({ user: { id: null, username } }, 'login', 'Inicio de sesión fallido', 'Contraseña incorrecta');
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }
  // "Recordarme en este dispositivo" (como en Bingo Z): la sesión del admin dura 90 días en vez de 30.
  const recordar = !!(req.body && req.body.recordar);
  const token = jwt.sign({ id: user.id, username: user.username, role: 'admin' }, SECRET, { expiresIn: recordar ? '90d' : '30d' });
  registrarLog({ user: { id: user.id, username: user.username } }, 'login', 'Inicio de sesión', null);
  res.json({ token, user: { id: user.id, username: user.username, role: 'admin' } });
});

// ---------- LOGIN / REGISTRO DE JUGADOR (nombre + teléfono, sin clave) ----------
// En Bingo J&V cada persona compra sus propias cartas desde el
// sistema: entra con su nombre y su número de WhatsApp (el número la identifica;
// si no existía, se registra en el momento — ya no hace falta estar en ninguna
// lista). Acepta el número con o sin 0 inicial / código de país (+58).
// (normalizarTelefono y telefonoValido viven en ../telefonos.js: también las usa la edición del admin)
const { normalizarTelefono, telefonoValido } = require('../telefonos');

router.post('/jugador', (req, res) => {
  // Bingo JY: los jugadores no tienen cuenta (consultan y juegan sus cartas sin iniciar sesión).
  return res.status(403).json({ error: 'En Bingo JY no hace falta crear una cuenta: consulta tus cartas con tu nombre o número.' });
  const nombre = String((req.body && req.body.nombre) || '').replace(/\s+/g, ' ').trim();
  const cod = String((req.body && req.body.pais) || '58').replace(/\D/g, '').slice(0, 3) || '58';
  const whatsapp = normalizarTelefono(req.body && req.body.whatsapp, cod);
  if (!nombre) return res.status(400).json({ error: 'Escribe tu nombre y apellido' });
  if (nombre.length > 80) return res.status(400).json({ error: 'El nombre es demasiado largo' });
  if (!whatsapp) return res.status(400).json({ error: 'Escribe tu número de WhatsApp' });
  if (!telefonoValido(whatsapp, cod)) {
    return res.status(400).json({ error: cod === '58' ? 'Revisa tu número de WhatsApp: debe tener 11 dígitos, por ejemplo 04121234567' : 'Revisa tu número de WhatsApp: escríbelo sin el código del país y con todos sus dígitos' });
  }
  let jugador = db.prepare('SELECT * FROM jugadores WHERE whatsapp = ?').get(whatsapp);
  if (jugador) {
    if (jugador.nombre !== nombre) {
      db.prepare('UPDATE jugadores SET nombre = ? WHERE id = ?').run(nombre, jugador.id);
      jugador.nombre = nombre;
    }
  } else {
    // Si el administrador ya había anotado a esta persona SOLO por nombre (sin
    // teléfono), se le enlaza el número en vez de duplicarla.
    const sinTelefono = buscarPorNombre(nombre).exactos.filter((j) => !j.whatsapp);
    if (sinTelefono.length === 1) {
      db.prepare('UPDATE jugadores SET whatsapp = ? WHERE id = ?').run(whatsapp, sinTelefono[0].id);
      jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(sinTelefono[0].id);
    } else {
      const info = db.prepare('INSERT INTO jugadores (nombre, whatsapp) VALUES (?, ?)').run(nombre, whatsapp);
      jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(info.lastInsertRowid);
    }
  }
  // "Recordarme en este dispositivo": la sesión del jugador dura 90 días en vez de 30.
  const recordar = !!(req.body && req.body.recordar);
  const token = jwt.sign({ id: jugador.id, role: 'jugador', nombre: jugador.nombre, whatsapp: jugador.whatsapp }, SECRET, { expiresIn: recordar ? '90d' : '30d' });
  res.json({ token, user: { id: jugador.id, nombre: jugador.nombre, whatsapp: jugador.whatsapp, role: 'jugador', marcadoAutomatico: !!jugador.marcado_automatico } });
});

// ---------- ENTRAR A LA SALA DE JUEGO (enlace directo ?ver=sala) ----------
// La persona escribe su NOMBRE, o el número de UNO de sus cartones (no hacen falta todos), y entra a jugar
// sin WhatsApp. Es una sesión "solo sala" (token con `sala: true`): puede ver y jugar sus cartones, pero no
// comprar — para comprar tiene que entrar con su nombre y WhatsApp. Si el texto coincide con varias
// personas, devuelve `opciones` para que elija.
router.post('/sala', (req, res) => {
  // Bingo JY: los jugadores no tienen cuenta (consultan y juegan sus cartas sin iniciar sesión).
  return res.status(403).json({ error: 'En Bingo JY no hace falta crear una cuenta: consulta tus cartas con tu nombre o número.' });
  const texto = String((req.body && req.body.texto) || '').replace(/\s+/g, ' ').trim();
  if (!texto) return res.status(400).json({ error: 'Escribe tu nombre o el número de uno de tus cartones' });
  if (texto.length > 80) return res.status(400).json({ error: 'El texto es demasiado largo' });
  let jugador = null;
  if (/^\d{1,6}$/.test(texto)) {
    // Número de carta (el grupo en venta por combo, el número en venta individual): se busca en los sorteos
    // vigentes, primero el que está en juego.
    const sorteos = db.prepare("SELECT id, tipo_venta FROM sorteos WHERE estatus IN ('activo','en_juego') ORDER BY CASE estatus WHEN 'en_juego' THEN 0 ELSE 1 END, id DESC").all();
    for (const s of sorteos) {
      const columna = s.tipo_venta > 1 ? 'grupo' : 'numero';
      const c = db.prepare(`SELECT owner_id FROM cartones WHERE sorteo_id = ? AND ${columna} = ? AND owner_id IS NOT NULL AND estado IN ('vendido','pagado') LIMIT 1`).get(s.id, Number(texto));
      if (c) { jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(c.owner_id); break; }
    }
    if (!jugador) return res.status(404).json({ error: 'No encontramos un cartón con ese número a nombre de alguien. Revisa el número o escribe tu nombre.' });
  } else {
    const { exactos, parciales } = buscarPorNombre(texto);
    if (exactos.length >= 1) {
      // Con nombres repetidos, la persona que tiene cartas en el sorteo en juego (o el más reciente activo).
      const vigente = db.prepare("SELECT id FROM sorteos WHERE estatus IN ('activo','en_juego') ORDER BY CASE estatus WHEN 'en_juego' THEN 0 ELSE 1 END, id DESC LIMIT 1").get();
      jugador = elegirPorNombre(exactos, vigente ? vigente.id : null);
    }
    else if (parciales.length === 1) jugador = parciales[0];
    else if (parciales.length > 1) return res.json({ opciones: parciales.slice(0, 10).map((j) => j.nombre) });
    else return res.status(404).json({ error: 'No encontramos ese nombre. Escríbelo como lo diste al comprar, o usa el número de uno de tus cartones.' });
  }
  const token = jwt.sign({ id: jugador.id, role: 'jugador', nombre: jugador.nombre, whatsapp: jugador.whatsapp, sala: true }, SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id: jugador.id, nombre: jugador.nombre, whatsapp: jugador.whatsapp, role: 'jugador', sala: true, marcadoAutomatico: !!jugador.marcado_automatico } });
});

router.get('/me', requireAuth, (req, res) => {
  if (req.user.role === 'admin') {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'No encontrado' });
    return res.json({ user: { id: user.id, username: user.username, role: 'admin' } });
  }
  const jugador = db.prepare('SELECT * FROM jugadores WHERE id = ?').get(req.user.id);
  if (!jugador) return res.status(404).json({ error: 'No encontrado' });
  res.json({ user: { id: jugador.id, nombre: jugador.nombre, whatsapp: jugador.whatsapp, role: 'jugador', ...(req.user.sala ? { sala: true } : {}), marcadoAutomatico: !!jugador.marcado_automatico } });
});

// El jugador prende/apaga para sí mismo el marcado automático de sus
// cartones cuando el bot o el admin cantan un número (ver
// marcarNumeroAutomatico en routes/cartones.js) -- quien prefiere tocar sus
// cartones a mano, como en el bingo físico, puede apagarlo sin afectar a nadie más.
router.put('/jugador/marcado-automatico', requireAuth, (req, res) => {
  if (req.user.role !== 'jugador') return res.status(403).json({ error: 'Solo un jugador puede cambiar esta preferencia' });
  const activo = !!req.body.activo;
  db.prepare('UPDATE jugadores SET marcado_automatico = ? WHERE id = ?').run(activo ? 1 : 0, req.user.id);
  // Al activarlo se marca de golpe lo que ya se cantó (cartones + panel de apoyo).
  if (activo) require('./cartones').sincronizarMarcadoAutomatico(req.user.id, req.app.get('io'));
  res.json({ ok: true, marcadoAutomatico: activo });
});

// ---------- USUARIOS ADMINISTRADORES (gestión desde Configuración) ----------
router.get('/usuarios', requireAuth, requireAdmin, (req, res) => {
  const usuarios = db.prepare('SELECT id, username, created_at FROM users ORDER BY id ASC').all();
  res.json({ usuarios });
});

router.post('/usuarios', requireAuth, requireAdmin, async (req, res) => {
  const username = (req.body.username || '').trim();
  const { password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Usuario y contraseña son obligatorios' });
  if (password.length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
  const existe = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existe) return res.status(400).json({ error: 'Ya existe un usuario con ese nombre' });
  const hash = await bcrypt.hash(password, 10);
  const info = db.prepare(`INSERT INTO users (username, password, role) VALUES (?, ?, 'admin')`).run(username, hash);
  registrarLog(req, 'usuarios', 'Creó un usuario administrador', username);
  res.json({ ok: true, usuario: { id: info.lastInsertRowid, username } });
});

router.put('/usuarios/:id/password', requireAuth, requireAdmin, async (req, res) => {
  const { password } = req.body;
  if (!password || password.length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
  const usuario = db.prepare('SELECT id, username FROM users WHERE id = ?').get(req.params.id);
  if (!usuario) return res.status(404).json({ error: 'Usuario no encontrado' });
  const hash = await bcrypt.hash(password, 10);
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, req.params.id);
  registrarLog(req, 'usuarios', 'Cambió una contraseña', usuario.username);
  res.json({ ok: true });
});

router.delete('/usuarios/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'No podés eliminar tu propio usuario' });
  const total = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (total <= 1) return res.status(400).json({ error: 'Debe quedar al menos un usuario administrador' });
  const usuario = db.prepare('SELECT username FROM users WHERE id = ?').get(id);
  const info = db.prepare('DELETE FROM users WHERE id = ?').run(id);
  if (!info.changes) return res.status(404).json({ error: 'Usuario no encontrado' });
  registrarLog(req, 'usuarios', 'Eliminó un usuario administrador', usuario?.username);
  res.json({ ok: true });
});

module.exports = router;
