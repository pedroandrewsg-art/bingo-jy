// routes/historial.js — Historial de sorteos jugados y de lo que ha jugado cada persona (solo admin).
// Los datos salen de las copias que guarda ../historial.js (siguen aunque se borre el sorteo).
const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../authMiddleware');
const { refrescar } = require('../historial');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const MES_RE = /^\d{4}-\d{2}$/;
const mesDe = (req) => (MES_RE.test(String(req.query.mes || '')) ? String(req.query.mes) : '');

// Meses con sorteos jugados (para el selector del filtro), del más reciente al más antiguo.
router.get('/meses', (req, res) => {
  refrescar();
  const meses = db
    .prepare('SELECT mes, COUNT(*) sorteos, SUM(cartones) cartones FROM historial_sorteos WHERE mes != \'\' GROUP BY mes ORDER BY mes DESC')
    .all();
  res.json({ meses });
});

// Sorteos jugados (opcionalmente de un mes), con totales.
router.get('/sorteos', (req, res) => {
  refrescar();
  const mes = mesDe(req);
  const rows = db
    .prepare('SELECT * FROM historial_sorteos WHERE (? = \'\' OR mes = ?) ORDER BY fecha_hora DESC, sorteo_id DESC')
    .all(mes, mes);
  res.json({ sorteos: rows.map((r) => ({ ...r, figuras: JSON.parse(r.figuras || '[]') })) });
});

// Un sorteo con todos sus participantes.
router.get('/sorteos/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM historial_sorteos WHERE sorteo_id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Ese sorteo no está en el historial' });
  const participantes = db
    .prepare('SELECT * FROM historial_participantes WHERE sorteo_id = ? ORDER BY cartones DESC, nombre COLLATE NOCASE ASC')
    .all(req.params.id)
    .map((p) => ({ ...p, ganadas: JSON.parse(p.ganadas || '[]') }));
  res.json({ sorteo: { ...s, figuras: JSON.parse(s.figuras || '[]') }, participantes });
});

// Personas y cuántos cartones jugaron (en un mes o en total). Filtros: q (nombre/WhatsApp),
// min / max de cartones jugados en ese periodo.
router.get('/jugadores', (req, res) => {
  refrescar();
  const mes = mesDe(req);
  const q = String(req.query.q || '').trim();
  const min = Math.max(0, parseInt(req.query.min, 10) || 0);
  const maxRaw = parseInt(req.query.max, 10);
  const max = Number.isFinite(maxRaw) && maxRaw >= 0 ? maxRaw : 1e9;
  const like = '%' + q + '%';
  const rows = db
    .prepare(
      `SELECT p.jugador_id, MAX(p.nombre) nombre, MAX(p.whatsapp) whatsapp,
              COUNT(DISTINCT p.sorteo_id) sorteos, SUM(p.cartas) cartas, SUM(p.cartones) cartones,
              SUM(p.regalo) regalo, ROUND(SUM(p.monto), 2) monto, ROUND(SUM(p.premios), 2) premios
       FROM historial_participantes p JOIN historial_sorteos s ON s.sorteo_id = p.sorteo_id
       WHERE (? = '' OR s.mes = ?) AND (? = '' OR p.nombre LIKE ? OR p.whatsapp LIKE ?)
       GROUP BY p.jugador_id
       HAVING SUM(p.cartones) >= ? AND SUM(p.cartones) <= ?
       ORDER BY cartones DESC, nombre COLLATE NOCASE ASC`
    )
    .all(mes, mes, q, like, like, min, max);
  res.json({ mes, jugadores: rows });
});

// Detalle de una persona: cada sorteo que jugó y el resumen por mes.
router.get('/jugadores/:id', (req, res) => {
  const mes = mesDe(req);
  const sorteos = db
    .prepare(
      `SELECT s.sorteo_id, s.nombre sorteo_nombre, s.fecha_hora, s.mes, s.color, p.cartas, p.cartones, p.regalo, p.monto, p.premios, p.ganadas
       FROM historial_participantes p JOIN historial_sorteos s ON s.sorteo_id = p.sorteo_id
       WHERE p.jugador_id = ? AND (? = '' OR s.mes = ?) ORDER BY s.fecha_hora DESC`
    )
    .all(req.params.id, mes, mes)
    .map((r) => ({ ...r, ganadas: JSON.parse(r.ganadas || '[]') }));
  const porMes = db
    .prepare(
      `SELECT s.mes, COUNT(*) sorteos, SUM(p.cartas) cartas, SUM(p.cartones) cartones
       FROM historial_participantes p JOIN historial_sorteos s ON s.sorteo_id = p.sorteo_id
       WHERE p.jugador_id = ? GROUP BY s.mes ORDER BY s.mes DESC`
    )
    .all(req.params.id);
  res.json({ sorteos, porMes });
});

module.exports = router;
