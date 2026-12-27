// nombres.js — Identificar a un jugador SOLO por su nombre (Bingo J&V).
// El admin anota "María Pérez" y el jugador escribe "maria perez": se comparan
// sin acentos, sin mayúsculas y sin espacios de más.
const db = require('./db');

function normalizar(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// ¿Todas las palabras que escribió quien busca están en el nombre guardado?
// ("perez maria" también encuentra a "María Pérez"; "mar" encuentra a "María").
function coincide(consulta, nombreGuardado) {
  const palabras = normalizar(consulta).split(' ').filter(Boolean);
  const guardado = normalizar(nombreGuardado);
  return palabras.length > 0 && palabras.every((p) => guardado.includes(p));
}

// { exactos, parciales }: exactos = mismo nombre (normalizado); parciales =
// contienen lo escrito. Cada fila es la de la tabla jugadores.
function buscarPorNombre(consulta) {
  const q = normalizar(consulta);
  if (!q) return { exactos: [], parciales: [] };
  const todos = db.prepare('SELECT * FROM jugadores ORDER BY id ASC').all();
  const exactos = todos.filter((j) => normalizar(j.nombre) === q);
  const parciales = todos.filter((j) => coincide(consulta, j.nombre));
  return { exactos, parciales };
}

function cartasActivas(jugadorId) {
  return db.prepare("SELECT COUNT(DISTINCT sorteo_id || '-' || COALESCE(grupo, numero)) c FROM cartones WHERE owner_id = ? AND estado IN ('vendido','pagado')").get(jugadorId).c;
}

// Cuando varias personas tienen el MISMO nombre (ej. una anotada a mano por el admin sin teléfono y otra que se
// registró en la app con su WhatsApp), antes se tomaba siempre la más vieja: las cartas (y los regalos) quedaban a
// nombre de ese registro y el jugador que entra con su cuenta no las veía en la sala. Ahora se prefiere, en orden:
// la que ya tiene cartas en este sorteo, la que tiene WhatsApp (cuenta de la app) y, por último, la más vieja.
function elegirPorNombre(exactos, sorteoId) {
  if (!exactos || !exactos.length) return null;
  if (exactos.length === 1) return exactos[0];
  const tieneCartas = (j) => sorteoId != null && !!db.prepare("SELECT 1 FROM cartones WHERE sorteo_id = ? AND owner_id = ? AND estado IN ('vendido','pagado') LIMIT 1").get(sorteoId, j.id);
  const conCartas = exactos.filter(tieneCartas);
  const base = conCartas.length ? conCartas : exactos;
  return base.find((j) => j.whatsapp) || base[0];
}

module.exports = { normalizar, coincide, buscarPorNombre, cartasActivas, elegirPorNombre };
