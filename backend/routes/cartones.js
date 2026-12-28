// routes/cartones.js
const express = require('express');
const db = require('../db');
const { coincide: coincideNombre, normalizar: normalizarNombre } = require('../nombres');
const { evaluarRegalosAutomaticos, enRangoRegalo } = require('../regalos');
const { requireAuth, requireAdmin } = require('../authMiddleware');
const { generateUniqueCards } = require('../cardGenerator');
const { getPatternDef, checkPattern, buildMarkedMatrix, nearWinNumbers, celdasGanadoras } = require('../patterns');
const { figurasActivas, computeStats, activaTrasDe } = require('./sorteos');
const { registrarLog } = require('../logActividad');

const { resolverComprasVerificadas } = require('../comprasVerificadas');
const router = express.Router();

// ¿Este jugador ya ganó `patron` en este sorteo? Se usa para excluirlo de las
// figuras que dependen de esa (ej. quien pegó Cartón Lleno no compite en el
// Picado) -- exclusión a nivel jugador completo: si tiene más cartones, esos
// también quedan fuera de la figura dependiente, no solo el que ganó.
function jugadorGanoPatron(sorteoId, patron, jugadorId) {
  if (!jugadorId) return false;
  return !!db.prepare('SELECT 1 FROM ganadores WHERE sorteo_id = ? AND patron = ? AND jugador_id = ?').get(sorteoId, patron, jugadorId);
}

function parseCard(c) {
  return { ...c, grid: JSON.parse(c.grid), marcados: JSON.parse(c.marcados) };
}

// Quien JUEGA un cartón: su delegado ("jugar por otra persona", ver cartones_delegados) si lo tiene, y si no, su dueño. El marcado
// automático y el panel de apoyo 1-75 siguen la preferencia de quien juega, no la de quien lo compró (antes, si el dueño tenía el marcado
// automático apagado, a quien jugaba sus cartones no se le marcaba nada aunque él lo tuviera activado).
const SQL_JUEGA = 'COALESCE(cd.jugador_id, c.owner_id)';
const SQL_UNE_DELEGADO = 'LEFT JOIN cartones_delegados cd ON cd.carton_id = c.id';

// "Jugar por otra persona": ¿quién tiene delegado este cartón (además del
// dueño) para marcarlo en la sala de juego? null si nadie lo tomó.
function delegadoDeCarton(cartonId) {
  return (
    db
      .prepare(
        `SELECT cd.jugador_id, j.nombre FROM cartones_delegados cd
         JOIN jugadores j ON j.id = cd.jugador_id WHERE cd.carton_id = ?`
      )
      .get(cartonId) || null
  );
}

// Para cada figura activa del sorteo que este carton todavia no completó, ¿le
// falta exactamente 1 número? Devuelve [{patron, numeros: [..]}] (un patron
// puede aparecer con más de un número si hay varias líneas a 1 de cerrar).
function cercaDeGanar(carton, activos) {
  const grid = JSON.parse(carton.grid);
  const sorteoCerca = db.prepare('SELECT solo_cantados, cantador_activo, numeros_extraidos FROM sorteos WHERE id = ?').get(carton.sorteo_id);
  const marcadosSet = numerosQueValen(sorteoCerca, new Set(JSON.parse(carton.marcados)));
  const out = [];
  for (const patron of activos) {
    const base = activaTrasDe(patron);
    if (base && jugadorGanoPatron(carton.sorteo_id, base, carton.owner_id)) continue; // "quedó picado": ya ganó la figura base, no compite acá
    const matrix = buildMarkedMatrix(grid, marcadosSet);
    if (checkPattern(patron, matrix)) continue; // ya lo completó (reclamo aparte)
    const numeros = nearWinNumbers(patron, grid, marcadosSet);
    if (numeros.length) out.push({ patron, label: getPatternDef(patron)?.label || patron, numeros });
  }
  return out;
}

// Revisa un carton recién marcado contra las figuras activas del sorteo; por
// cada figura que ahora se completa, crea un reclamo pendiente (si no existe
// ya uno para ese carton+patron, en cualquier estado — evita que un cartón
// invalidado-pero-dejado-en-juego vuelva a reclamar la misma figura en cada
// click posterior). Emite 'bingo-reclamo' por cada reclamo nuevo.
// "Solo marcar lo que se anuncia": true si este sorteo tiene la restricción
// prendida (check del panel + cantador activo) y el número aún no se cantó.
// Solo se aplica al MARCAR; desmarcar siempre se permite.
function noCantadoBloqueado(sorteo, numero) {
  if (!sorteo || !sorteo.solo_cantados || !sorteo.cantador_activo) return false;
  let extraidos = [];
  try { extraidos = JSON.parse(sorteo.numeros_extraidos || '[]'); } catch (e) { extraidos = []; }
  return !extraidos.includes(Number(numero));
}

// Marcas del cartón que valen para reclamar. Con "solo marcar lo que se anuncia" prendido, SOLO cuentan las que
// están en los números cantados: una marca vieja de un número que el admin anuló (o que nunca salió) no puede
// completar una figura. Sin esa restricción valen todas las marcas del jugador.
// Números que valen para el BINGO de un cartón. Si el admin está cantando por el sistema (hay números en
// numeros_extraidos), la verdad son los NÚMEROS CANTADOS: el bingo se detecta y se valida contra ellos, sin
// importar lo que el jugador haya marcado o desmarcado (tocar un número ya marcado lo desmarcaba y el sistema
// dejaba de ver el bingo -- caso cartón #130, 27-oct). Sin "solo marcar lo que se anuncia" también suman las
// marcas propias del jugador (comportamiento de siempre). Sin números en el sistema (sorteador externo) valen
// solo las marcas, como antes.
function numerosQueValen(sorteo, marcadosSet) {
  let cantados = [];
  try { cantados = JSON.parse((sorteo && sorteo.numeros_extraidos) || '[]'); } catch (e) { cantados = []; }
  if (!cantados.length) return marcasQueValen(sorteo, marcadosSet);
  const set = new Set(cantados);
  if (!sorteo.solo_cantados) marcadosSet.forEach((n) => set.add(n));
  return set;
}
function cantadosDe(sorteo) {
  try { return new Set(JSON.parse((sorteo && sorteo.numeros_extraidos) || '[]')); } catch (e) { return new Set(); }
}

function marcasQueValen(sorteo, marcadosSet) {
  if (!sorteo || !sorteo.solo_cantados || !sorteo.cantador_activo) return marcadosSet;
  let cantados = [];
  try { cantados = JSON.parse(sorteo.numeros_extraidos || '[]'); } catch (e) { cantados = []; }
  const set = new Set(cantados);
  return new Set([...marcadosSet].filter((n) => set.has(n)));
}

// Regla "solo vale el bingo con la ÚLTIMA bola": cuando el admin anuncia con el panel de 75 números (cantador activo)
// y los jugadores solo pueden marcar lo anunciado, un bingo solo se puede cantar con la bola que acaba de salir. Si la
// figura ya estaba completa ANTES de la última bola (el jugador marcó tarde, p. ej. completó con el 36 cuando ya salió
// el 6), ese bingo ya no vale. Devuelve las figuras rechazadas por llegar tarde para avisar al jugador.
function reglaUltimaBolaActiva(sorteo) {
  return !!(sorteo && sorteo.solo_cantados && sorteo.cantador_activo);
}
function ultimaBolaCantada(sorteo) {
  try {
    const lista = JSON.parse((sorteo && sorteo.numeros_extraidos) || '[]');
    return lista.length ? lista[lista.length - 1] : null;
  } catch (e) { return null; }
}

// Este sistema NO detecta ni reclama bingos (los ganadores se anuncian en el grupo): estas funciones quedan sin efecto porque varios
// lugares las siguen llamando. Devuelven la lista (vacía) de figuras que "llegaron tarde".
function evaluarReclamos() {
  return [];
}

// Marcado automático: cuando se canta un número (bot de WhatsApp o botón manual del
// admin, ver agregarNumeroCantado/llamar-numero en routes/sorteos), se marca en TODOS
// los cartones vendidos/pagados con dueño, sin importar si ese dueño está jugando por el
// sistema o tiene `marcado_automatico` apagado -- el bingo se detecta siempre, aunque la
// persona nunca haya entrado a la app. `marcado_automatico` (ver PUT
// /auth/jugador/marcado-automatico) solo gobierna el panel de apoyo 1-75 del propio
// jugador (una comodidad visual mientras juega); ya no decide si su cartón se marca o no.
// Solo agrega la marca si todavía no estaba (evita reescribir de más si el jugador ya la
// había tocado él mismo justo antes de que esto corriera).
// Vuelve a evaluar TODOS los cartones con dueño del sorteo contra la figura en
// juego: al cambiar el turno (se cerró la anterior), los que ya tenían la nueva
// figura completa generan su reclamo en ese momento.
function reevaluarCartones() {
  // sin reclamos de bingo: no hay nada que reevaluar
}

// El admin ANULÓ un número que había cantado por error (tocó de nuevo la bolilla): se
// quita esa marca de TODOS los cartones (ahora siempre se marcan todos, ver
// marcarNumeroAutomatico) y del panel de apoyo 1-75 de quienes lo tengan (marcado
// automático activado, o todos si "solo marcar lo que se anuncia" los obliga a
// depender de él) -- y los reclamos que dependían de ese número se retiran: ya no
// valen y, cuando el número salga de verdad, el cartón puede reclamar otra vez.
function revertirNumeroAnulado(sorteoId, numero, io) {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteoId);
  if (!sorteo) return;
  const aTodosTablero = !!(sorteo.solo_cantados && sorteo.cantador_activo);
  // Panel de apoyo de quien juega cada cartón (el delegado, si lo hay) y también el del dueño.
  const duenosTablero = db
    .prepare(
      `SELECT DISTINCT p.id AS id FROM (
         SELECT c.owner_id AS id FROM cartones c WHERE c.sorteo_id = ? AND c.owner_id IS NOT NULL
         UNION
         SELECT cd.jugador_id AS id FROM cartones c JOIN cartones_delegados cd ON cd.carton_id = c.id WHERE c.sorteo_id = ? AND c.owner_id IS NOT NULL
       ) p JOIN jugadores j ON j.id = p.id ${aTodosTablero ? '' : 'WHERE j.marcado_automatico = 1'}`
    )
    .all(sorteoId, sorteoId)
    .map((r) => r.id);
  const tocados = [];
  db.transaction(() => {
    db.prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id IS NOT NULL`).all(sorteoId).forEach((c) => {
      if (!JSON.parse(c.grid).some((fila) => fila.includes(numero))) return;
      const marcados = JSON.parse(c.marcados);
      if (marcados.includes(numero)) db.prepare('UPDATE cartones SET marcados = ? WHERE id = ?').run(JSON.stringify(marcados.filter((n) => n !== numero)), c.id);
      tocados.push(c.id); // con o sin marca: su reclamo dependía de este número cantado
    });
    if (duenosTablero.length) {
      const marcasDuenos = duenosTablero.map(() => '?').join(',');
      db.prepare(`SELECT * FROM tablero_marcas WHERE sorteo_id = ? AND jugador_id IN (${marcasDuenos})`).all(sorteoId, ...duenosTablero).forEach((t) => {
        const nums = JSON.parse(t.numeros);
        if (nums.includes(numero)) db.prepare('UPDATE tablero_marcas SET numeros = ? WHERE id = ?').run(JSON.stringify(nums.filter((n) => n !== numero)), t.id);
      });
    }
  })();
  // Reclamos de figuras en juego (pendientes o invalidados) de esos cartones que ya no se cumplen: se retiran.
  const activos = figurasActivas(sorteoId);
  const retirados = [];
  tocados.forEach((id) => {
    const c = db.prepare('SELECT * FROM cartones WHERE id = ?').get(id);
    const matrix = buildMarkedMatrix(JSON.parse(c.grid), numerosQueValen(db.prepare('SELECT solo_cantados, cantador_activo, numeros_extraidos FROM sorteos WHERE id = ?').get(sorteoId), new Set(JSON.parse(c.marcados))));
    db.prepare("SELECT * FROM reclamos WHERE carton_id = ? AND estado IN ('pendiente','invalido')").all(id).forEach((r) => {
      if (!activos.includes(r.patron) || checkPattern(r.patron, matrix)) return;
      db.prepare('DELETE FROM reclamos WHERE id = ?').run(r.id);
      if (r.estado === 'pendiente') retirados.push(r);
    });
  });
  retirados.forEach((r) => {
    io.to(`sorteo-${sorteoId}`).to('admins').emit('bingo-reclamo-resuelto', {
      sorteoId: Number(sorteoId), reclamoId: r.id, cartonId: r.carton_id, cartonNumero: r.carton_numero, patron: r.patron, estado: 'invalido', motivo: 'numero_anulado',
    });
  });
  if (tocados.length) io.to(`sorteo-${sorteoId}`).emit('cartones-actualizados', { sorteoId: Number(sorteoId) });
}

// Al ACTIVAR el marcado automático a mitad de juego, se ponen al día de una vez el panel
// de apoyo 1-75 y los cartones del jugador con los números ya cantados.
function sincronizarMarcadoAutomatico(jugadorId, io) {
  const jug = db.prepare('SELECT marcado_automatico FROM jugadores WHERE id = ?').get(jugadorId);
  if (!jug || !jug.marcado_automatico) return; // solo se pone al día quien lo tiene activado
  db.prepare("SELECT id, numeros_extraidos FROM sorteos WHERE estatus = 'en_juego'").all().forEach((sorteo) => {
    const cantados = JSON.parse(sorteo.numeros_extraidos || '[]');
    if (!cantados.length) return;
    const row = getTableroRow(jugadorId, sorteo.id);
    const tablero = new Set(JSON.parse(row.numeros));
    const antes = tablero.size;
    cantados.forEach((n) => tablero.add(n));
    // Sus cartones también se ponen al día con lo ya cantado (solo se marcan solos con esta opción activa).
    let cambioCartones = false;
    db.prepare(`SELECT c.id, c.grid, c.marcados FROM cartones c ${SQL_UNE_DELEGADO} WHERE c.sorteo_id = ? AND ${SQL_JUEGA} = ?`).all(sorteo.id, jugadorId).forEach((c) => {
      const delCarton = new Set(JSON.parse(c.grid).flat().filter((v) => v !== null));
      const marcados = new Set(JSON.parse(c.marcados));
      const n0 = marcados.size;
      cantados.forEach((n) => { if (delCarton.has(n)) marcados.add(n); });
      if (marcados.size !== n0) { db.prepare('UPDATE cartones SET marcados = ? WHERE id = ?').run(JSON.stringify([...marcados]), c.id); cambioCartones = true; }
    });
    if (tablero.size === antes && !cambioCartones) return;
    db.prepare('UPDATE tablero_marcas SET numeros = ? WHERE id = ?').run(JSON.stringify([...tablero]), row.id);
    io.to(`sorteo-${sorteo.id}`).emit('cartones-actualizados', { sorteoId: Number(sorteo.id) });
  });
}

function marcarNumeroAutomatico(sorteoId, numero, io) {
  // Panel de apoyo 1-75 (tablero_marcas): también se marca solo para quien tiene el
  // marcado automático, aunque el número no esté en ninguno de sus cartones (el panel
  // es el anotador de lo que ya salió). Antes solo se marcaban los cartones y el panel
  // se quedaba en blanco.
  let cambioTablero = false;
  const jugadoresAuto = db.prepare(
    `SELECT DISTINCT p.id AS id FROM (
       SELECT c.owner_id AS id FROM cartones c WHERE c.sorteo_id = ? AND c.owner_id IS NOT NULL
       UNION
       SELECT cd.jugador_id AS id FROM cartones c JOIN cartones_delegados cd ON cd.carton_id = c.id WHERE c.sorteo_id = ? AND c.owner_id IS NOT NULL
     ) p JOIN jugadores j ON j.id = p.id WHERE j.marcado_automatico = 1`
  ).all(sorteoId, sorteoId);
  // Todo en UNA transacción: antes cada jugador era una escritura aparte (cientos por bolilla) y el servidor se quedaba ocupado
  // varios segundos con cada número, frenando a todos los demás.
  const actualizaTablero = db.prepare('UPDATE tablero_marcas SET numeros = ? WHERE id = ?');
  db.transaction(() => {
    jugadoresAuto.forEach(({ id }) => {
      const row = getTableroRow(id, sorteoId);
      const tablero = new Set(JSON.parse(row.numeros));
      if (tablero.has(numero)) return;
      tablero.add(numero);
      actualizaTablero.run(JSON.stringify([...tablero]), row.id);
      cambioTablero = true;
    });
  })();

  // Solo se MARCAN solos los cartones de quien tiene el marcado automático activado (quien lo tiene apagado marca a mano). "Quien" = quien
  // JUEGA el cartón (su delegado, si lo hay; si no, el dueño). Ya no se revisa si alguien completó una figura: este sistema no reclama bingos.
  const cartones = db
    .prepare(`SELECT c.id, c.grid, c.marcados FROM cartones c ${SQL_UNE_DELEGADO} JOIN jugadores j ON j.id = ${SQL_JUEGA}
              WHERE c.sorteo_id = ? AND c.owner_id IS NOT NULL AND j.marcado_automatico = 1`)
    .all(sorteoId)
    .filter((c) => JSON.parse(c.grid).some((fila) => fila.includes(numero)) && !JSON.parse(c.marcados).includes(numero));
  if (!cartones.length) {
    if (cambioTablero) io.to(`sorteo-${sorteoId}`).emit('cartones-actualizados', { sorteoId: Number(sorteoId) });
    return;
  }

  // Todo en una sola transacción (antes eran cientos de escrituras sueltas por cada bolilla).
  const actualizaCarton = db.prepare('UPDATE cartones SET marcados = ? WHERE id = ?');
  db.transaction((rows) => {
    rows.forEach((c) => {
      const marcados = new Set(JSON.parse(c.marcados));
      marcados.add(numero);
      actualizaCarton.run(JSON.stringify([...marcados]), c.id);
    });
  })(cartones);

  io.to(`sorteo-${sorteoId}`).emit('cartones-actualizados', { sorteoId: Number(sorteoId) });
}

// Varios ganadores en la misma figura: el premio de la figura se REPARTE en partes iguales entre todos. Se recalcula
// con cada ganador nuevo (o al revertir uno) y solo en los premios todavía NO pagados. Devuelve la parte de cada uno.
function repartirPremio(sorteoId, patron, premioFigura) {
  if (premioFigura === undefined) {
    const f = (computeStats(sorteoId).figuras || []).find((x) => x.patron === patron);
    premioFigura = f ? f.premio : 0;
  }
  const n = db.prepare('SELECT COUNT(*) c FROM ganadores WHERE sorteo_id = ? AND patron = ?').get(sorteoId, patron).c;
  if (!n) return premioFigura;
  const parte = +(premioFigura / n).toFixed(2);
  db.prepare('UPDATE ganadores SET premio = ? WHERE sorteo_id = ? AND patron = ? AND pagado = 0').run(parte, sorteoId, patron);
  return parte;
}

// Registra un ganador (tabla ganadores), anuncia por socket y cierra la
// figura del sorteo. Se usa al validar un reclamo (marcado en la app).
function confirmarGanador({ sorteoId, cartonId, patron, io }) {
  const stats = computeStats(sorteoId);
  const figura = stats.figuras.find((f) => f.patron === patron);
  const premioFigura = figura ? figura.premio : 0;
  let premio = premioFigura;
  const cartonFull = cartonId ? db.prepare('SELECT * FROM cartones WHERE id = ?').get(cartonId) : null;
  const jugador = cartonFull && cartonFull.owner_id
    ? db.prepare('SELECT nombre FROM jugadores WHERE id = ?').get(cartonFull.owner_id)
    : null;
  // Snapshot de quién jugó el cartón si no fue el dueño (ver evaluarReclamos).
  const delegado = cartonFull ? delegadoDeCarton(cartonFull.id) : null;
  const jugadoPor = delegado && cartonFull && delegado.jugador_id !== cartonFull.owner_id ? delegado : null;

  const insertInfo = db.prepare(
    `INSERT INTO ganadores (sorteo_id, jugador_id, carton_id, patron, premio, jugado_por_id, jugado_por_nombre, marcados) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sorteoId, cartonFull ? cartonFull.owner_id : null, cartonId, patron, premio, jugadoPor ? jugadoPor.jugador_id : null, jugadoPor ? jugadoPor.nombre : null, cartonFull ? cartonFull.marcados : null);

  // Un ganador nuevo vuelve a activar el aviso "¿cerrar esta figura?" aunque antes se hubiera pospuesto.
  db.prepare('UPDATE sorteo_patrones SET cierre_pospuesto = 0 WHERE sorteo_id = ? AND patron = ?').run(sorteoId, patron);
  premio = repartirPremio(sorteoId, patron, premioFigura); // si empató con otros, el premio se reparte
  // VARIOS GANADORES por figura (siempre): validar un bingo NO cierra la figura. Quien empató puede seguir siendo
  // validado (cada ganador cobra el premio completo de la figura) y el admin la cierra a mano con "Cerrar figura"
  // cuando ya juntó a todos (ver PUT /sorteos/:id/figuras/:patron/cerrar); ahí pasa la siguiente figura, desde 0.

  io.to(`sorteo-${sorteoId}`).to('admins').emit('bingo-ganador', {
    sorteoId: Number(sorteoId),
    ganadorId: insertInfo.lastInsertRowid,
    usuario: jugador ? jugador.nombre : 'N/A',
    usuarioId: cartonFull ? cartonFull.owner_id : null,
    cartonId,
    cartonNumero: cartonFull ? cartonFull.numero : null,
    grupo: cartonFull ? cartonFull.grupo : null,
    letra: cartonFull ? cartonFull.letra : null,
    color: cartonFull ? cartonFull.color : null,
    grid: cartonFull ? JSON.parse(cartonFull.grid) : null,
    marcados: cartonFull ? JSON.parse(cartonFull.marcados) : null,
    numerosGanadores: cartonFull ? celdasGanadoras(patron, JSON.parse(cartonFull.grid), new Set(JSON.parse(cartonFull.marcados))) : [],
    patron,
    premio,
    jugadoPorNombre: jugadoPor ? jugadoPor.nombre : null,
  });
  io.emit('sorteos-cambio', {});

  // El ganador ya NO se anuncia en el grupo de WhatsApp: el bot solo canta los números.
}

// Inventario con filtros: numero, color, estado, sorteo_id
router.get('/', requireAuth, requireAdmin, (req, res) => {
  const { numero, color, estado, sorteo_id, grupo } = req.query;
  // ocupados=1: solo los que ya tienen dueño o están apartados (no los libres). resumen=1: sin el dibujo (grid) ni las marcas, que son
  // lo que más pesa: el panel del sorteo pide el resumen y solo trae el cartón completo de la carta que se abre (?grupo=).
  const resumen = req.query.resumen === '1';
  const columnas = resumen ? 'c.id, c.numero, c.color, c.sorteo_id, c.grupo, c.letra, c.estado, c.owner_id, c.es_regalo, j.nombre as owner_nombre' : 'c.*, j.nombre as owner_nombre, j.whatsapp as owner_whatsapp';
  let sql = `SELECT ${columnas} FROM cartones c LEFT JOIN jugadores j ON j.id = c.owner_id WHERE 1=1`;
  const params = [];
  if (numero) { sql += ' AND c.numero = ?'; params.push(numero); }
  if (color) { sql += ' AND c.color = ?'; params.push(color); }
  if (estado) { sql += ' AND c.estado = ?'; params.push(estado); }
  if (sorteo_id) { sql += ' AND c.sorteo_id = ?'; params.push(sorteo_id); }
  if (grupo) { sql += ' AND c.grupo = ?'; params.push(grupo); }
  if (req.query.ocupados === '1') sql += " AND c.estado != 'disponible'";
  sql += ' ORDER BY c.numero ASC';
  const rows = db.prepare(sql).all(...params);
  res.json({ cartones: resumen ? rows : rows.map(parseCard) });
});

// Generar lote masivo independiente (color, desde, hasta), sin sorteo asociado
router.post('/lote', requireAuth, requireAdmin, (req, res) => {
  const { color, desde, hasta } = req.body;
  const d = parseInt(desde, 10);
  const h = parseInt(hasta, 10);
  if (!color || Number.isNaN(d) || Number.isNaN(h) || h < d) {
    return res.status(400).json({ error: 'Datos de lote inválidos' });
  }
  const total = h - d + 1;
  try {
    const grids = generateUniqueCards(total);
    const insert = db.prepare(
      `INSERT INTO cartones (numero, color, grid, sorteo_id, grupo, estado, marcados) VALUES (?, ?, ?, NULL, NULL, 'disponible', '[]')`
    );
    const tx = db.transaction((grids) => {
      grids.forEach((grid, i) => insert.run(d + i, color, JSON.stringify(grid)));
    });
    tx(grids);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  res.json({ ok: true, total });
});

router.put('/disponible', requireAuth, requireAdmin, (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'Selecciona al menos un cartón' });
  const stmt = db.prepare(`UPDATE cartones SET estado = 'disponible', owner_id = NULL, es_regalo = 0, marcados = '[]' WHERE id = ?`);
  const stmtDelegado = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
  const tx = db.transaction((ids) => ids.forEach((id) => { stmt.run(id); stmtDelegado.run(id); }));
  tx(ids);
  registrarLog(req, 'cartones', 'Liberó cartón(es) por lote', `${ids.length} cartón(es)`);
  res.json({ ok: true });
});

// Busca cartones de un sorteo por el nombre del dueño (coincidencia parcial,
// sin importar mayúsculas). Si el match trae más de una persona distinta, no
// se elige ninguna — se devuelve el listado para que el admin sea más
// específico, en vez de arriesgarse a tocar los cartones de otra persona.
function cartonesPorNombre(sorteoId, nombre) {
  // Por nombre sin acentos ni mayúsculas ("maria" encuentra a "María Pérez").
  const rows = db
    .prepare(
      `SELECT c.*, j.nombre AS owner_nombre FROM cartones c
       JOIN jugadores j ON j.id = c.owner_id
       WHERE c.sorteo_id = ?`
    )
    .all(sorteoId)
    .filter((r) => coincideNombre(nombre, r.owner_nombre));
  const nombresDistintos = [...new Set(rows.map((r) => r.owner_nombre))];
  if (nombresDistintos.length > 1) {
    // Si el texto escrito coincide EXACTO con uno de los nombres, se usa ese
    // (ignora los demás parciales) — así escribir el nombre completo de
    // alguien nunca queda ambiguo solo porque además es substring de otro.
    const exacto = nombresDistintos.find((n) => normalizarNombre(n) === normalizarNombre(nombre));
    if (exacto) return { rows: rows.filter((r) => r.owner_nombre === exacto) };
    return { error: `Hay varias personas que coinciden con "${nombre}": ${nombresDistintos.join(', ')}. Sé más específico.` };
  }
  return { rows };
}

// Candidatos para el selector de "verificar/liberar por nombre" del admin —
// a diferencia de cartonesPorNombre() (que exige que el texto resuelva a UNA
// sola persona o falla con error), esto siempre devuelve la lista completa de
// coincidencias para que el admin elija a mano — necesario porque nombres con
// emojis/apodos/apellidos parecidos ("Pedro 🎉" vs "Pedro Gómez") son
// substrings unos de otros y texto libre nunca puede distinguirlos con certeza.
function jugadoresPorNombre(sorteoId, nombre, columna) {
  const rows = db
    .prepare(
      `SELECT DISTINCT c.owner_id, j.nombre AS owner_nombre, c.${columna} AS num, c.estado
       FROM cartones c JOIN jugadores j ON j.id = c.owner_id
       WHERE c.sorteo_id = ? AND j.nombre LIKE ? COLLATE NOCASE`
    )
    .all(sorteoId, `%${nombre}%`);
  const porJugador = new Map();
  rows.forEach((r) => {
    if (!porJugador.has(r.owner_id)) {
      porJugador.set(r.owner_id, { jugadorId: r.owner_id, nombre: r.owner_nombre, cartas: new Set(), pagadas: 0, pendientes: 0 });
    }
    const j = porJugador.get(r.owner_id);
    if (!j.cartas.has(r.num)) {
      j.cartas.add(r.num);
      if (r.estado === 'pagado') j.pagadas++; else j.pendientes++;
    }
  });
  return [...porJugador.values()]
    .map((j) => ({ jugadorId: j.jugadorId, nombre: j.nombre, totalCartas: j.cartas.size, pagadas: j.pagadas, pendientes: j.pendientes }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

router.get('/buscar-jugadores', requireAuth, requireAdmin, (req, res) => {
  const { sorteo_id, nombre } = req.query;
  if (!sorteo_id || !nombre || !nombre.trim()) return res.json({ jugadores: [] });
  const sorteo = db.prepare('SELECT tipo_venta FROM sorteos WHERE id = ?').get(sorteo_id);
  const columna = sorteo && sorteo.tipo_venta > 1 ? 'grupo' : 'numero';
  res.json({ jugadores: jugadoresPorNombre(sorteo_id, nombre.trim(), columna) });
});

// ---------- VERIFICACIÓN DE VENTAS (por números de cartón, por jugador elegido del selector, o por nombre suelto) ----------
// El admin recibe el comprobante por WhatsApp y confirma el pago aquí.
router.put('/verificar-pago', requireAuth, requireAdmin, (req, res) => {
  const { sorteo_id, numeros, nombre, jugador_id } = req.body;
  if (!sorteo_id || (!jugador_id && !nombre && (!Array.isArray(numeros) || !numeros.length))) {
    return res.status(400).json({ error: 'Indica el sorteo y al menos un número de cartón, un jugador o un nombre' });
  }
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteo_id);
  // En combos, "Registro de Cartas Vendidas" solo muestra el número de
  // "Carta" (grupo) — nunca el número interno de cada cartón físico — así
  // que el admin siempre escribe el número de carta. En venta individual,
  // numero y grupo son el mismo valor. Buscar por la columna equivocada
  // podría chocar con el numero/grupo de OTRA carta distinta, por eso se
  // elige una sola columna según el tipo de venta, nunca ambas a la vez.
  const columna = sorteo && sorteo.tipo_venta > 1 ? 'grupo' : 'numero';

  let rows, noEncontrados;
  if (jugador_id) {
    // Match exacto por ID (viene del selector de "buscar-jugadores") — sin
    // ambigüedad posible, a diferencia de la búsqueda por texto de abajo.
    rows = db.prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id = ?`).all(sorteo_id, jugador_id);
    noEncontrados = [];
  } else if (nombre && nombre.trim()) {
    const resultado = cartonesPorNombre(sorteo_id, nombre.trim());
    if (resultado.error) return res.status(400).json({ error: resultado.error });
    rows = resultado.rows;
    noEncontrados = rows.length ? [] : [nombre.trim()];
  } else {
    const placeholders = numeros.map(() => '?').join(',');
    rows = db.prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND ${columna} IN (${placeholders})`).all(sorteo_id, ...numeros);
    noEncontrados = numeros.filter((n) => !rows.some((r) => r[columna] === n));
  }

  const pagables = rows.filter((c) => c.estado === 'vendido');
  // Dedupe: un combo x4 son 4 filas con el mismo grupo, pero se reporta una sola vez.
  const yaPagados = [...new Set(rows.filter((c) => c.estado === 'pagado').map((c) => c[columna]))];
  const noApartados = [...new Set(rows.filter((c) => c.estado === 'disponible').map((c) => c[columna]))];

  const tx = db.transaction(() => {
    // reservado_en = NULL: ya está pagada, así que el reloj de la reserva no debe seguir corriendo.
    const stmt = db.prepare(`UPDATE cartones SET estado = 'pagado', reservado_en = NULL WHERE id = ?`);
    pagables.forEach((c) => stmt.run(c.id));
  });
  tx();

  if (pagables.length) req.app.get('io').to(`sorteo-${sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(sorteo_id) });
  // La compra del jugador queda verificada y se le avisa ("¡Pago verificado!"), igual que al verificar un comprobante.
  const porDueno = new Map();
  pagables.forEach((c) => { if (c.owner_id) porDueno.set(c.owner_id, [...(porDueno.get(c.owner_id) || []), c.id]); });
  porDueno.forEach((ids, jid) => resolverComprasVerificadas(req.app.get('io'), jid, sorteo_id, ids));

  const verificados = [...new Set(pagables.map((c) => c[columna]))];
  if (verificados.length) registrarLog(req, 'cartones', 'Confirmó pago', `#${verificados.join(', #')} (Sorteo #${sorteo_id})`);

  // Regalo automático: cada persona cuyo pago se acaba de confirmar puede haber completado "N pagadas".
  const regalosAutomaticos = [];
  if (sorteo && sorteo.regalo_activo) {
    const duenos = [...new Set(pagables.map((c) => c.owner_id).filter(Boolean))];
    duenos.forEach((jid) => {
      const dadas = evaluarRegalosAutomaticos(sorteo, jid);
      if (dadas.length) {
        const j = db.prepare('SELECT nombre FROM jugadores WHERE id = ?').get(jid);
        regalosAutomaticos.push({ jugador: j ? j.nombre : 'N/A', cartas: dadas });
        registrarLog(req, 'cartones', 'Regalo automático', `${j ? j.nombre : 'N/A'}: carta(s) ${dadas.join(', ')} (Sorteo #${sorteo_id})`);
      }
    });
    if (regalosAutomaticos.length) {
      const io = req.app.get('io');
      io.to(`sorteo-${sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(sorteo_id) });
      io.emit('sorteos-cambio', {});
    }
  }

  res.json({ ok: true, verificados, yaPagados, noApartados, noEncontrados, regalosAutomaticos });
});

// Libera cartones (vendido o pagado) de vuelta a disponible, por número o por nombre del dueño, dentro de un sorteo
router.put('/liberar', requireAuth, requireAdmin, (req, res) => {
  const { sorteo_id, numeros, nombre, jugador_id } = req.body;
  if (!sorteo_id || (!jugador_id && !nombre && (!Array.isArray(numeros) || !numeros.length))) {
    return res.status(400).json({ error: 'Indica el sorteo y al menos un número de cartón, un jugador o un nombre' });
  }
  const sorteo = db.prepare('SELECT tipo_venta FROM sorteos WHERE id = ?').get(sorteo_id);
  // Misma lógica que verificar-pago: una sola columna (grupo para combos,
  // numero para venta individual) para no chocar con otra carta distinta.
  const columna = sorteo && sorteo.tipo_venta > 1 ? 'grupo' : 'numero';

  let rows, noEncontrados;
  if (jugador_id) {
    rows = db.prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id = ?`).all(sorteo_id, jugador_id);
    noEncontrados = [];
  } else if (nombre && nombre.trim()) {
    const resultado = cartonesPorNombre(sorteo_id, nombre.trim());
    if (resultado.error) return res.status(400).json({ error: resultado.error });
    rows = resultado.rows;
    noEncontrados = rows.length ? [] : [nombre.trim()];
  } else {
    const placeholders = numeros.map(() => '?').join(',');
    rows = db.prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND ${columna} IN (${placeholders})`).all(sorteo_id, ...numeros);
    noEncontrados = numeros.filter((n) => !rows.some((r) => r[columna] === n));
  }

  // Una carta PAGADA no se suelta por error: sin confirmación explícita (confirmarPagadas) no se libera nada y se avisa
  // cuáles son y de quién (así otra persona no puede comprar una carta que ya pagó alguien).
  const pagadas = rows.filter((c) => c.estado === 'pagado' && !c.es_regalo);
  if (pagadas.length && !req.body.confirmarPagadas) {
    const duenos = new Map(db.prepare('SELECT id, nombre FROM jugadores').all().map((j) => [j.id, j.nombre]));
    return res.status(409).json({
      error: `Ya están PAGADAS: ${[...new Set(pagadas.map((c) => c[columna]))].join(', ')}. Si las liberas, otra persona podrá comprarlas.`,
      pagadas: pagadas.map((c) => ({ carta: c[columna], jugador: duenos.get(c.owner_id) || 'N/A' })),
    });
  }

  const tx = db.transaction(() => {
    const stmt = db.prepare(`UPDATE cartones SET estado = 'disponible', owner_id = NULL, es_regalo = 0, marcados = '[]' WHERE id = ?`);
    const stmtDelegado = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
    rows.forEach((c) => { stmt.run(c.id); stmtDelegado.run(c.id); });
  });
  tx();

  if (rows.length) req.app.get('io').to(`sorteo-${sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(sorteo_id) });

  const liberados = [...new Set(rows.map((c) => c[columna]))];
  if (liberados.length) registrarLog(req, 'cartones', 'Liberó cartón(es)', `#${liberados.join(', #')} (Sorteo #${sorteo_id})`);

  res.json({ ok: true, liberados, noEncontrados });
});

router.delete('/', requireAuth, requireAdmin, (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'Selecciona al menos un cartón' });
  const stmt = db.prepare('DELETE FROM cartones WHERE id = ?');
  const tx = db.transaction((ids) => ids.forEach((id) => stmt.run(id)));
  tx(ids);
  registrarLog(req, 'cartones', 'Eliminó cartón(es) suelto(s)', `${ids.length} cartón(es)`);
  res.json({ ok: true });
});

// Listado ligero (numero + estado) de un sorteo, para la grilla de selección
// del jugador al comprar. No requiere permisos de admin.
router.get('/disponibles/:sorteoId', requireAuth, (req, res) => {
  // Las cartas de regalo "aparte" (fuera del rango de venta) NO están a la venta: solo las ve el admin
  // (para marcarlas como 🎁 en su panel); un jugador nunca las ve como cartas disponibles.
  const sorteo = db.prepare('SELECT rango_desde, rango_hasta FROM sorteos WHERE id = ?').get(req.params.sorteoId);
  const esAdmin = req.user && req.user.role === 'admin';
  const rows = sorteo && !esAdmin
    ? db.prepare('SELECT id, numero, estado, grupo FROM cartones WHERE sorteo_id = ? AND grupo BETWEEN ? AND ? ORDER BY numero ASC').all(req.params.sorteoId, sorteo.rango_desde, sorteo.rango_hasta)
    : db.prepare('SELECT id, numero, estado, grupo FROM cartones WHERE sorteo_id = ? ORDER BY numero ASC').all(req.params.sorteoId);
  res.json({ cartones: rows });
});

// Vista previa de cartones de la tienda: devuelve el contenido (grid) de las cartas pedidas para
// que el jugador las abra en grande antes de elegir. Solo cartas a la venta (nunca las de regalo) y
// solo las libres o las propias: el cartón de otra persona no se muestra.
router.get('/vista/:sorteoId', requireAuth, (req, res) => {
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(req.params.sorteoId);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });
  const grupos = [...new Set(String(req.query.grupos || '').split(',').map((n) => parseInt(n, 10)).filter((n) => Number.isInteger(n)))].slice(0, 12);
  const unidades = [];
  grupos.forEach((g) => {
    if (g < sorteo.rango_desde || g > sorteo.rango_hasta || enRangoRegalo(sorteo, g)) return;
    const rows = db.prepare('SELECT id, numero, color, grid, estado, owner_id, grupo, letra FROM cartones WHERE sorteo_id = ? AND grupo = ? ORDER BY letra ASC, numero ASC').all(sorteo.id, g);
    if (!rows.length) return;
    const visible = rows.every((c) => c.estado === 'disponible' || c.owner_id === req.user.id);
    if (!visible) return;
    unidades.push({ grupo: g, cartones: rows.map((c) => ({ id: c.id, numero: c.numero, color: c.color, grid: JSON.parse(c.grid), estado: c.estado, grupo: c.grupo, letra: c.letra })) });
  });
  res.json({ unidades });
});

// Cartones propios del jugador autenticado
// Historial de figuras que el jugador autenticado ya ganó en un sorteo —
// para mostrarlo de forma persistente en la sala de juego (no solo el aviso
// que aparece un instante y se cierra).
router.get('/mis-ganadores/:sorteoId', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT g.patron, g.premio, g.fecha, c.numero AS carton_numero, c.grupo, c.letra
       FROM ganadores g LEFT JOIN cartones c ON c.id = g.carton_id
       LEFT JOIN cartones_delegados cd ON cd.carton_id = g.carton_id
       WHERE g.sorteo_id = ? AND (g.jugador_id = ? OR cd.jugador_id = ?)
       ORDER BY g.fecha ASC`
    )
    .all(req.params.sorteoId, req.user.id, req.user.id);
  res.json({
    ganadores: rows.map((r) => ({ ...r, label: getPatternDef(r.patron)?.label || r.patron })),
  });
});

// Cartones propios Y los que juego por delegación de otro (ver POST/DELETE
// /delegar más abajo) -- la propiedad (owner_id, a quién le toca el premio)
// no cambia, esto solo amplía qué cartones puede VER/MARCAR req.user en la
// sala de juego.
// ¿Tiene el jugador cartones PROPIOS apartados sin pagar en un sorteo que aún
// no ha empezado? Lo usa el recordatorio de pago por voz: se consulta en cada
// aviso para no seguir hablando cuando ya se verificó el pago o el juego arrancó.
router.get('/pendientes-pago', requireAuth, (req, res) => {
  const { n } = db
    .prepare(
      `SELECT COUNT(*) n FROM cartones c
       JOIN sorteos s ON s.id = c.sorteo_id
       WHERE c.owner_id = ? AND c.estado = 'vendido' AND s.estatus = 'activo'`
    )
    .get(req.user.id);
  res.json({ pendientes: n });
});

router.get('/mias', requireAuth, (req, res) => {
  const { sorteo_id } = req.query;
  let sql = `
    SELECT c.*, (c.owner_id = ?) AS propio, owner.nombre AS dueno_nombre,
           cd.jugador_id AS delegado_id, dg.nombre AS delegado_nombre
    FROM cartones c
    LEFT JOIN jugadores owner ON owner.id = c.owner_id
    LEFT JOIN cartones_delegados cd ON cd.carton_id = c.id
    LEFT JOIN jugadores dg ON dg.id = cd.jugador_id
    WHERE (c.owner_id = ? OR cd.jugador_id = ?)`;
  const params = [req.user.id, req.user.id, req.user.id];
  // Sala de juego: el jugador solo ve las cartas del sorteo que el administrador activó (sorteos.sala_activa). Las de otro
  // sorteo que compró para una fecha posterior no se mezclan (se avisan en `proximos`). La tienda pide el sorteo que está
  // comprando con incluir_inactivos=1 para ver sus cartas por pagar.
  const soloSala = req.user.role !== 'admin' && !(sorteo_id && req.query.incluir_inactivos);
  if (soloSala) sql += ' AND c.sorteo_id IN (SELECT id FROM sorteos WHERE sala_activa = 1)';
  if (sorteo_id) { sql += ' AND c.sorteo_id = ?'; params.push(sorteo_id); }
  sql += ' ORDER BY c.numero ASC';
  const rows = db.prepare(sql).all(...params);
  const proximos = req.user.role === 'admin' ? [] : db.prepare(
    `SELECT s.id AS sorteo_id, s.nombre, s.color, s.fecha_hora, COUNT(DISTINCT c.grupo) AS cantidad,
            COUNT(DISTINCT CASE WHEN c.estado = 'pagado' THEN c.grupo END) AS pagadas
     FROM cartones c JOIN sorteos s ON s.id = c.sorteo_id
     WHERE c.owner_id = ? AND c.estado IN ('vendido','pagado') AND c.es_regalo = 0 AND s.sala_activa = 0 AND s.estatus IN ('activo','en_juego','pausado')
     GROUP BY s.id ORDER BY s.fecha_hora ASC`
  ).all(req.user.id);
  const activosPorSorteo = new Map();
  res.json({
    proximos,
    cartones: rows.map((c) => {
      if (!activosPorSorteo.has(c.sorteo_id)) activosPorSorteo.set(c.sorteo_id, figurasActivas(c.sorteo_id));
      return {
        ...parseCard(c),
        propio: !!c.propio,
        duenoNombre: c.dueno_nombre,
        jugadoPorId: c.delegado_id,
        jugadoPorNombre: c.delegado_id && c.delegado_id !== c.owner_id ? c.delegado_nombre : null,
        cercaDeGanar: cercaDeGanar(c, activosPorSorteo.get(c.sorteo_id)),
      };
    }),
  });
});

// ---------- JUGAR POR OTRA PERSONA (delegación de cartones) ----------
// Un jugador que compró cartas pero no puede estar presente deja que otro
// las juegue por él: se busca al dueño por nombre o WhatsApp DENTRO del
// mismo sorteo (no expone al resto de la base de jugadores), se listan sus
// cartas y se eligen cuáles tomar. La propiedad (owner_id / a quién le toca
// el premio) nunca cambia -- ver GET /mias, que ya devuelve juntas las
// propias y las delegadas.

// Búsqueda de candidatos para delegar: solo entre quienes tienen cartones
// vendidos/pagados en ESTE sorteo (no toda la base de jugadores).
router.get('/buscar-jugador', requireAuth, (req, res) => {
  const sorteoId = Number(req.query.sorteo_id);
  const q = (req.query.q || '').trim();
  if (!sorteoId || !q) return res.json({ jugadores: [] });
  const rows = db
    .prepare(
      `SELECT DISTINCT j.id, j.nombre, j.whatsapp
       FROM jugadores j JOIN cartones c ON c.owner_id = j.id
       WHERE c.sorteo_id = ? AND c.estado IN ('vendido','pagado') AND j.id != ?
         AND (j.nombre LIKE ? COLLATE NOCASE OR j.whatsapp LIKE ?)
       ORDER BY j.nombre ASC LIMIT 20`
    )
    .all(sorteoId, req.user.id, `%${q}%`, `%${q}%`);
  res.json({ jugadores: rows });
});

// Cartas (agrupadas por carta/combo) de otro jugador en un sorteo, para
// elegir cuáles tomar. Incluye si ya alguien la está jugando.
router.get('/de-jugador/:jugadorId', requireAuth, (req, res) => {
  const sorteoId = Number(req.query.sorteo_id);
  const jugadorId = Number(req.params.jugadorId);
  if (!sorteoId) return res.status(400).json({ error: 'Falta sorteo_id' });
  const rows = db
    .prepare(
      `SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id = ? AND estado IN ('vendido','pagado')
       ORDER BY grupo ASC, letra ASC`
    )
    .all(sorteoId, jugadorId);
  // Si ya le pedí (pendiente de que el dueño responda) alguna de estas
  // cartas, lo marco acá -- así el botón de "elegir" no deja pedirla de
  // nuevo mientras espera respuesta (ver solicitudPendiente en el frontend).
  const solicitudesMias = new Set(
    db
      .prepare(
        `SELECT grupos FROM solicitudes_delegacion
         WHERE sorteo_id = ? AND propietario_id = ? AND solicitante_id = ? AND estado = 'pendiente'`
      )
      .all(sorteoId, jugadorId, req.user.id)
      .flatMap((r) => JSON.parse(r.grupos))
  );

  const porGrupo = new Map();
  rows.forEach((c) => {
    const g = c.grupo != null ? c.grupo : c.numero;
    if (!porGrupo.has(g)) porGrupo.set(g, []);
    porGrupo.get(g).push(c);
  });
  const grupos = [...porGrupo.entries()].map(([grupo, cartones]) => {
    const delegado = delegadoDeCarton(cartones[0].id);
    return {
      grupo,
      cartones: cartones.map(parseCard),
      delegadoId: delegado ? delegado.jugador_id : null,
      delegadoNombre: delegado ? delegado.nombre : null,
      delegadoSoyYo: delegado ? delegado.jugador_id === req.user.id : false,
      solicitudPendiente: solicitudesMias.has(grupo),
    };
  });
  res.json({ grupos });
});

// Pide jugar una o más cartas de otro jugador -- YA NO da acceso directo:
// queda pendiente hasta que el dueño real de esas cartas la apruebe (ver
// PUT /solicitudes-delegacion/:id). Si ya había una solicitud pendiente mía
// para este mismo dueño+sorteo, se reemplaza por esta (mismo criterio que el
// upsert que antes hacía /delegar directo, pero ahora sobre la solicitud).
router.post('/delegar', requireAuth, (req, res) => {
  const { sorteo_id, jugador_id, grupos } = req.body;
  if (!sorteo_id || !jugador_id || !Array.isArray(grupos) || !grupos.length) {
    return res.status(400).json({ error: 'Faltan sorteo_id, jugador_id o grupos' });
  }
  if (Number(jugador_id) === req.user.id) {
    return res.status(400).json({ error: 'No puedes jugar tus propias cartas de esta forma' });
  }
  const placeholders = grupos.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id = ? AND grupo IN (${placeholders})`)
    .all(sorteo_id, jugador_id, ...grupos);
  if (!rows.length) return res.status(404).json({ error: 'No se encontraron esas cartas' });

  const solicitadas = [];
  const yaTomadas = [];
  const gruposPorGrupoId = new Map();
  rows.forEach((c) => {
    const actual = delegadoDeCarton(c.id);
    if (actual && actual.jugador_id !== req.user.id) {
      yaTomadas.push({ grupo: c.grupo, nombre: actual.nombre });
      return;
    }
    gruposPorGrupoId.set(c.grupo, true);
  });
  const grupos_ok = [...gruposPorGrupoId.keys()];

  if (grupos_ok.length) {
    const existente = db
      .prepare(
        `SELECT id, grupos FROM solicitudes_delegacion
         WHERE sorteo_id = ? AND propietario_id = ? AND solicitante_id = ? AND estado = 'pendiente'`
      )
      .get(sorteo_id, jugador_id, req.user.id);
    if (existente) {
      const combinados = [...new Set([...JSON.parse(existente.grupos), ...grupos_ok])];
      db.prepare(`UPDATE solicitudes_delegacion SET grupos = ?, creado_en = datetime('now') WHERE id = ?`).run(JSON.stringify(combinados), existente.id);
    } else {
      db.prepare(
        `INSERT INTO solicitudes_delegacion (sorteo_id, propietario_id, solicitante_id, grupos) VALUES (?, ?, ?, ?)`
      ).run(sorteo_id, jugador_id, req.user.id, JSON.stringify(grupos_ok));
    }
    solicitadas.push(...grupos_ok);
    const solicitante = db.prepare('SELECT nombre FROM jugadores WHERE id = ?').get(req.user.id);
    req.app.get('io').to(`sorteo-${sorteo_id}`).emit('solicitud-delegacion', {
      sorteoId: Number(sorteo_id),
      propietarioId: Number(jugador_id),
      solicitanteId: req.user.id,
      solicitanteNombre: solicitante?.nombre || 'Alguien',
      grupos: grupos_ok,
    });
  }

  res.json({ ok: true, solicitadas, yaTomadas });
});

// Solicitudes pendientes DIRIGIDAS A MÍ (soy el dueño de esas cartas) en un
// sorteo -- para mostrarlas al entrar/reconectar aunque me haya perdido el
// aviso en vivo por socket (mismo criterio de red de seguridad que reclamos).
router.get('/solicitudes-delegacion', requireAuth, (req, res) => {
  const sorteoId = Number(req.query.sorteo_id);
  if (!sorteoId) return res.json({ solicitudes: [] });
  const rows = db
    .prepare(
      `SELECT s.id, s.grupos, s.creado_en, j.id AS solicitante_id, j.nombre AS solicitante_nombre
       FROM solicitudes_delegacion s JOIN jugadores j ON j.id = s.solicitante_id
       WHERE s.sorteo_id = ? AND s.propietario_id = ? AND s.estado = 'pendiente'
       ORDER BY s.creado_en ASC`
    )
    .all(sorteoId, req.user.id);
  res.json({
    solicitudes: rows.map((r) => ({
      id: r.id,
      grupos: JSON.parse(r.grupos),
      solicitanteId: r.solicitante_id,
      solicitanteNombre: r.solicitante_nombre,
      creadoEn: r.creado_en,
    })),
  });
});

// El dueño aprueba o rechaza -- solo él puede resolver su propia solicitud
// (ni el admin ni el solicitante). Aprobar recién acá crea las filas de
// cartones_delegados (mismo upsert que tenía el /delegar viejo).
router.put('/solicitudes-delegacion/:id', requireAuth, (req, res) => {
  const solicitud = db.prepare('SELECT * FROM solicitudes_delegacion WHERE id = ?').get(req.params.id);
  if (!solicitud) return res.status(404).json({ error: 'Solicitud no encontrada' });
  if (solicitud.propietario_id !== req.user.id) return res.status(403).json({ error: 'Esta solicitud no es tuya' });
  if (solicitud.estado !== 'pendiente') return res.status(400).json({ error: 'Esta solicitud ya fue resuelta' });

  const aprobar = !!req.body.aprobar;
  const grupos = JSON.parse(solicitud.grupos);
  const tomadas = [];
  const yaTomadas = [];

  if (aprobar) {
    const placeholders = grupos.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id = ? AND grupo IN (${placeholders})`)
      .all(solicitud.sorteo_id, solicitud.propietario_id, ...grupos);
    const upsert = db.prepare(
      `INSERT INTO cartones_delegados (carton_id, jugador_id) VALUES (?, ?)
       ON CONFLICT(carton_id) DO UPDATE SET jugador_id = excluded.jugador_id, creado_en = datetime('now')`
    );
    const tx = db.transaction(() => {
      rows.forEach((c) => {
        const actual = delegadoDeCarton(c.id);
        if (actual && actual.jugador_id !== solicitud.solicitante_id) {
          yaTomadas.push({ grupo: c.grupo, nombre: actual.nombre });
          return;
        }
        upsert.run(c.id, solicitud.solicitante_id);
        tomadas.push(c.grupo);
      });
    });
    tx();
  }

  db.prepare(`UPDATE solicitudes_delegacion SET estado = ? WHERE id = ?`).run(aprobar ? 'aprobada' : 'rechazada', req.params.id);

  const propietario = db.prepare('SELECT nombre FROM jugadores WHERE id = ?').get(solicitud.propietario_id);
  const io = req.app.get('io');
  // Quien pasa a jugar esos cartones se pone al día con lo ya cantado si tiene el marcado automático activado.
  if (tomadas.length) sincronizarMarcadoAutomatico(solicitud.solicitante_id, io);
  if (tomadas.length) io.to(`sorteo-${solicitud.sorteo_id}`).emit('cartones-actualizados', { sorteoId: solicitud.sorteo_id });
  io.to(`sorteo-${solicitud.sorteo_id}`).emit('solicitud-delegacion-resuelta', {
    sorteoId: solicitud.sorteo_id,
    solicitudId: solicitud.id,
    solicitanteId: solicitud.solicitante_id,
    propietarioNombre: propietario?.nombre || 'El dueño',
    aprobado: aprobar,
    grupos: [...new Set(tomadas)],
  });
  res.json({ ok: true, aprobado: aprobar, tomadas: [...new Set(tomadas)], yaTomadas });
});

// Suelta cartas que se habían tomado -- puede hacerlo quien las tomó o el
// dueño real (para recuperar el control si ya no quiere que otro las juegue).
router.delete('/delegar', requireAuth, (req, res) => {
  const { sorteo_id, jugador_id, grupos } = req.body;
  if (!sorteo_id || !jugador_id || !Array.isArray(grupos) || !grupos.length) {
    return res.status(400).json({ error: 'Faltan sorteo_id, jugador_id o grupos' });
  }
  const placeholders = grupos.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id = ? AND grupo IN (${placeholders})`)
    .all(sorteo_id, jugador_id, ...grupos);
  const stmtBorrar = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
  const tx = db.transaction(() => {
    rows.forEach((c) => {
      const actual = delegadoDeCarton(c.id);
      const puedeQuitar = c.owner_id === req.user.id || (actual && actual.jugador_id === req.user.id);
      if (puedeQuitar) stmtBorrar.run(c.id);
    });
  });
  tx();
  // Al soltarlos vuelven a jugarlos su dueño: se pone al día si tiene el marcado automático activado.
  if (rows.length) sincronizarMarcadoAutomatico(jugador_id, req.app.get('io'));
  if (rows.length) req.app.get('io').to(`sorteo-${sorteo_id}`).emit('cartones-actualizados', { sorteoId: Number(sorteo_id) });
  res.json({ ok: true });
});

// ---------- CONSULTA PÚBLICA DE UNA CARTA/CARTÓN (sin login) ----------
// Cualquiera que sepa el número de carta (o cartón, si el sorteo no vende
// por combo) puede verla y descargarla — no requiere WhatsApp ni ningún
// dato del comprador, por eso no lleva requireAuth. Si el sorteo vende por
// combo, el número ingresado es el de "carta" (grupo) y se devuelven todos
// los cartones de esa carta juntos; si no, es el número del cartón directo.
router.get('/consulta', (req, res) => {
  const sorteoId = Number(req.query.sorteo_id);
  const numero = Number(req.query.numero);
  if (!sorteoId || !numero) {
    return res.status(400).json({ error: 'Indica el sorteo y el número de carta/cartón' });
  }
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteoId);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });

  const rows = sorteo.tipo_venta > 1
    ? db.prepare(
        `SELECT c.*, j.nombre AS owner_nombre FROM cartones c LEFT JOIN jugadores j ON j.id = c.owner_id
         WHERE c.sorteo_id = ? AND c.grupo = ? ORDER BY c.letra ASC`
      ).all(sorteoId, numero)
    : db.prepare(
        `SELECT c.*, j.nombre AS owner_nombre FROM cartones c LEFT JOIN jugadores j ON j.id = c.owner_id
         WHERE c.sorteo_id = ? AND c.numero = ?`
      ).all(sorteoId, numero);

  if (!rows.length) return res.json({ encontrado: false, cartones: [] });

  // Si esa carta ya tiene dueño, también se devuelven TODAS sus cartas de este sorteo: al tocar «Jugar mis cartones» se juegan todas juntas.
  const dueno = rows[0].owner_id;
  const todasDelDueno = dueno
    ? db.prepare(
        `SELECT c.*, j.nombre AS owner_nombre FROM cartones c LEFT JOIN jugadores j ON j.id = c.owner_id
         WHERE c.sorteo_id = ? AND c.owner_id = ? ORDER BY COALESCE(c.grupo, c.numero) ASC, c.letra ASC`
      ).all(sorteoId, dueno).map(parseCard)
    : [];

  res.json({
    encontrado: true,
    sorteo: { id: sorteo.id, color: sorteo.color, fecha_hora: sorteo.fecha_hora, estatus: sorteo.estatus, tipo_venta: sorteo.tipo_venta },
    cartones: rows.map(parseCard),
    todasDelDueno,
  });
});

// ---------- CONSULTA PÚBLICA POR NOMBRE (sin login) ----------
// Alternativa a /consulta cuando el usuario no sabe su número de carta:
// busca por nombre (parcial, sin importar mayúsculas) entre quienes ya
// tienen cartones asignados en ese sorteo y devuelve, por cada coincidencia,
// sus cartas agrupadas.
router.get('/consulta-nombre', (req, res) => {
  const sorteoId = Number(req.query.sorteo_id);
  const nombre = (req.query.nombre || '').trim();
  if (!sorteoId || !nombre) {
    return res.status(400).json({ error: 'Indica el sorteo y tu nombre' });
  }
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteoId);
  if (!sorteo) return res.status(404).json({ error: 'Sorteo no encontrado' });

  // Por nombre sin acentos ni mayúsculas ("maria perez" encuentra "María Pérez").
  const jugadoresMatch = db
    .prepare(
      `SELECT DISTINCT j.* FROM jugadores j
       JOIN cartones c ON c.owner_id = j.id AND c.sorteo_id = ?
       ORDER BY j.nombre ASC`
    )
    .all(sorteoId)
    .filter((j) => coincideNombre(nombre, j.nombre))
    .slice(0, 20);

  const resultados = jugadoresMatch.map((j) => {
    const rows = db
      .prepare('SELECT * FROM cartones WHERE sorteo_id = ? AND owner_id = ? ORDER BY grupo ASC, letra ASC')
      .all(sorteoId, j.id);
    const porGrupo = new Map();
    rows.forEach((r) => {
      const g = r.grupo != null ? r.grupo : r.numero;
      if (!porGrupo.has(g)) porGrupo.set(g, []);
      porGrupo.get(g).push(parseCard(r));
    });
    return {
      jugador_id: j.id,
      nombre: j.nombre,
      grupos: [...porGrupo.entries()].map(([grupo, cartones]) => ({ grupo, cartones })),
    };
  });

  res.json({
    sorteo: { id: sorteo.id, color: sorteo.color, fecha_hora: sorteo.fecha_hora, estatus: sorteo.estatus, tipo_venta: sorteo.tipo_venta },
    resultados,
  });
});

// Cartones de un jugador específico (admin)
router.get('/jugador/:jugadorId', requireAuth, requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM cartones WHERE owner_id = ? ORDER BY numero ASC').all(req.params.jugadorId);
  res.json({ cartones: rows.map(parseCard) });
});

// Marca/desmarca un número en UN cartón propio (tocar la casilla directo en
// el cartón). El marcado es manual porque ya no hay sorteador automático
// interno — el jugador escucha las bolillas de un sorteador externo.
router.put('/:id/marcar', requireAuth, (req, res) => {
  const { numero } = req.body;
  const carton = db.prepare('SELECT * FROM cartones WHERE id = ?').get(req.params.id);
  if (!carton) return res.status(404).json({ error: 'Cartón no encontrado' });
  const delegadoAuth = delegadoDeCarton(carton.id);
  const autorizado = carton.owner_id === req.user.id || req.user.role === 'admin' || (delegadoAuth && delegadoAuth.jugador_id === req.user.id);
  if (!autorizado) {
    return res.status(403).json({ error: 'No autorizado' });
  }
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(carton.sorteo_id);
  if (!sorteo || sorteo.estatus !== 'en_juego') {
    return res.status(400).json({ error: 'Este sorteo no está en juego todavía' });
  }
  const marcados = new Set(JSON.parse(carton.marcados));
  if (!marcados.has(numero) && req.user.role !== 'admin' && noCantadoBloqueado(sorteo, numero)) {
    return res.status(400).json({ error: 'Ese número todavía no fue cantado: solo puedes marcar los números que el administrador va anunciando.' });
  }
  if (marcados.has(numero) && req.user.role !== 'admin' && cantadosDe(sorteo).has(Number(numero))) {
    // Ya salió: queda marcado. Solo el admin puede anularlo.
    return res.status(400).json({ error: 'Ese número ya salió: queda marcado. Solo el administrador puede anularlo.' });
  }
  if (marcados.has(numero)) marcados.delete(numero); else marcados.add(numero);
  db.prepare('UPDATE cartones SET marcados = ? WHERE id = ?').run(JSON.stringify([...marcados]), carton.id);

  const actualizado = db.prepare('SELECT * FROM cartones WHERE id = ?').get(carton.id);
  const io = req.app.get('io');
  const bingoTardio = evaluarReclamos(actualizado, carton.sorteo_id, io);
  const activos = figurasActivas(carton.sorteo_id);
  res.json({ ok: true, marcados: [...marcados], bingoTardio, cercaDeGanar: cercaDeGanar(actualizado, activos) });
});

// Marca/desmarca un número en TODOS los cartones propios de un sorteo que lo
// contengan a la vez (tablero de apoyo 1-75). Una sola vuelta de red en vez
// de repetir la llamada anterior por cada cartón.
// Estado del panel de apoyo 1-75 del jugador para un sorteo — separado de
// los cartones, para que el número quede marcado ahí aunque no esté en
// ninguno de sus cartones (el panel también sirve como anotador de qué
// números ya se cantaron).
function getTableroRow(jugadorId, sorteoId) {
  let row = db.prepare('SELECT * FROM tablero_marcas WHERE jugador_id = ? AND sorteo_id = ?').get(jugadorId, sorteoId);
  if (!row) {
    db.prepare('INSERT INTO tablero_marcas (jugador_id, sorteo_id, numeros) VALUES (?, ?, ?)').run(jugadorId, sorteoId, '[]');
    row = db.prepare('SELECT * FROM tablero_marcas WHERE jugador_id = ? AND sorteo_id = ?').get(jugadorId, sorteoId);
  }
  return row;
}

// Mis marcas del panel de apoyo para un sorteo (para cargarlas al entrar o
// reconectar a la sala de juego).
router.get('/tablero/:sorteoId', requireAuth, (req, res) => {
  const row = getTableroRow(req.user.id, req.params.sorteoId);
  res.json({ marcados: JSON.parse(row.numeros) });
});

router.put('/marcar-numero', requireAuth, (req, res) => {
  const { sorteo_id, numero } = req.body;
  const n = Number(numero);
  if (!sorteo_id || !n) return res.status(400).json({ error: 'Faltan sorteo_id o numero' });
  const sorteo = db.prepare('SELECT * FROM sorteos WHERE id = ?').get(sorteo_id);
  if (!sorteo || sorteo.estatus !== 'en_juego') {
    return res.status(400).json({ error: 'Este sorteo no está en juego todavía' });
  }
  const propios = db
    .prepare(
      `SELECT DISTINCT c.* FROM cartones c
       LEFT JOIN cartones_delegados cd ON cd.carton_id = c.id
       WHERE (c.owner_id = ? OR cd.jugador_id = ?) AND c.sorteo_id = ?`
    )
    .all(req.user.id, req.user.id, sorteo_id)
    .filter((c) => JSON.parse(c.grid).some((fila) => fila.includes(n)));

  // El panel manda la dirección del toggle (marcar o desmarcar), y esa misma
  // dirección se aplica a los cartones propios que tengan el número — así
  // tocar el número en el panel o directo en un cartón siempre da el mismo
  // resultado en los dos lugares, tenga o no tenga el número algún cartón.
  const tableroRow = getTableroRow(req.user.id, sorteo_id);
  const tableroSet = new Set(JSON.parse(tableroRow.numeros));
  const marcando = !tableroSet.has(n);
  // Un número ya cantado no se borra: solo el admin puede anularlo (tocando la bolilla en su panel).
  if (!marcando && req.user.role !== 'admin' && cantadosDe(sorteo).has(n)) {
    return res.status(400).json({ error: 'Ese número ya salió: queda marcado. Solo el administrador puede anularlo.' });
  }
  if (marcando && noCantadoBloqueado(sorteo, n)) {
    return res.status(400).json({ error: 'Ese número todavía no fue cantado: solo puedes marcar los números que el administrador va anunciando.' });
  }
  if (marcando) tableroSet.add(n); else tableroSet.delete(n);

  const io = req.app.get('io');
  const tx = db.transaction((cartones) => {
    db.prepare('UPDATE tablero_marcas SET numeros = ? WHERE id = ?').run(JSON.stringify([...tableroSet]), tableroRow.id);
    cartones.forEach((c) => {
      const marcados = new Set(JSON.parse(c.marcados));
      if (marcando) marcados.add(n); else if (!cantadosDe(sorteo).has(n)) marcados.delete(n);
      db.prepare('UPDATE cartones SET marcados = ? WHERE id = ?').run(JSON.stringify([...marcados]), c.id);
    });
  });
  tx(propios);

  const activos = figurasActivas(sorteo_id);
  const actualizados = propios.map((c) => db.prepare('SELECT * FROM cartones WHERE id = ?').get(c.id));
  const bingoTardio = [...new Set(actualizados.flatMap((c) => evaluarReclamos(c, sorteo_id, io)))];
  res.json({
    ok: true,
    tableroMarcados: [...tableroSet],
    bingoTardio,
    cartones: actualizados.map((c) => ({
      id: c.id,
      marcados: JSON.parse(c.marcados),
      cercaDeGanar: cercaDeGanar(c, activos),
    })),
  });
});

// ---------- RECLAMOS DE BINGO (revisión del administrador) ----------

// Este sistema no tiene reclamos de bingo: estas dos consultas quedan vacías solo para que una pantalla vieja (en caché) no falle.
router.get('/reclamos', requireAuth, requireAdmin, (req, res) => res.json({ reclamos: [] }));
router.get('/mis-reclamos', requireAuth, (req, res) => res.json({ reclamos: [] }));

module.exports = { router, repartirPremio, revertirNumeroAnulado, marcarNumeroAutomatico, sincronizarMarcadoAutomatico, evaluarReclamos, confirmarGanador, reevaluarCartones };
