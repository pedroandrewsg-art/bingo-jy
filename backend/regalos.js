// regalos.js — Cartas de regalo de Bingo J&V.
//
// Al crear (o editar) un sorteo el admin elige un RANGO de cartas reservado para
// regalos ("cartas 91 a 100") y cada cuántas cartas PAGADAS se regala una. Las
// cartas del rango no se venden ni se asignan normalmente: solo salen como
// regalo, ya pagadas y sin costo. Se regalan solas cuando una persona completa
// cada "N pagadas", o a mano con el botón 🎁 Regalar.
//
// es_regalo en cartones: 0 = normal, 1 = regalo automático, 2 = regalo manual.
// (Los manuales no consumen el derecho al regalo automático de esa persona.)
// "Carta" = grupo de venta (en venta individual, grupo === numero).
//
// Una carta de regalo viene en la MISMA presentación que las de venta: si el sorteo es individual, 1 cartón; si es
// combo x2, x4..., la carta de regalo es un combo igual (cartones A, B...). Por eso el rango se cuenta por cartas
// igual en los dos casos (venta cartas 1-150 → regalo 151-154) y los números de cartón nunca chocan.
const db = require('./db');
const { obtenerPlantillas } = require('./plantillas');

function rangoRegalo(sorteo) {
  if (!sorteo || !sorteo.regalo_activo || !sorteo.regalo_desde || !sorteo.regalo_hasta) return null;
  return { desde: sorteo.regalo_desde, hasta: sorteo.regalo_hasta, cada: sorteo.regalo_cada || 0 };
}

function enRangoRegalo(sorteo, carta) {
  const r = rangoRegalo(sorteo);
  return !!r && carta >= r.desde && carta <= r.hasta;
}

// Valida y normaliza la configuración que llega del formulario.
// desdeSorteo/hastaSorteo: rango de cartas A LA VENTA del sorteo. El rango de regalo
// puede ser:
//   - APARTE (lo normal): completamente afuera (ej.: venta 1-100, regalo 400-500).
//     Esas cartas se CREAN además de las de venta y nunca cuentan como venta.
//   - DENTRO: completamente adentro (ej.: venta 1-100, regalo 91-100): se reservan
//     cartas que ya existen.
// Cruzarse a medias con el rango de venta no se permite.
const MAX_CARTAS_REGALO = 2000;
function leerRegalo(body, desdeSorteo, hastaSorteo) {
  if (!body.regalo_activo) return { activo: 0, desde: null, hasta: null, cada: null };
  const desde = parseInt(body.regalo_desde, 10);
  const hasta = parseInt(body.regalo_hasta, 10);
  const cada = parseInt(body.regalo_cada, 10);
  if (!Number.isInteger(desde) || !Number.isInteger(hasta) || desde < 1 || desde > hasta) return { error: 'Indica el rango de cartas de regalo (desde y hasta)' };
  if (hasta - desde + 1 > MAX_CARTAS_REGALO) return { error: `El rango de regalo es muy grande (máximo ${MAX_CARTAS_REGALO} cartas)` };
  if (!Number.isInteger(cada) || cada < 1) return { error: 'Indica cada cuántas cartas pagadas se regala una (1 o más)' };
  const dentro = desde >= desdeSorteo && hasta <= hastaSorteo;
  const aparte = hasta < desdeSorteo || desde > hastaSorteo;
  if (!dentro && !aparte) {
    return { error: `El rango de regalo no puede cruzarse con las cartas a la venta (${desdeSorteo} a ${hastaSorteo}). Elígelo completamente aparte (por ejemplo ${hastaSorteo + 1} a ${hastaSorteo + 100}) o completamente dentro.` };
  }
  return { activo: 1, desde, hasta, cada, modo: aparte ? 'aparte' : 'dentro' };
}

// Deja en el sorteo exactamente las cartas de regalo "aparte" que corresponden
// a la configuración: crea las que faltan y quita las que sobran (solo si están
// libres). Las cartas fuera del rango de venta SON las de regalo aparte.
// estricto = true: si sobra alguna ya entregada/asignada, no hace nada y avisa.
function sincronizarCartasRegalo(sorteoId, color, tipoVenta, ventaDesde, ventaHasta, conf, estricto) {
  const existentes = db
    .prepare("SELECT grupo, MIN(estado = 'disponible') AS libre FROM cartones WHERE sorteo_id = ? AND (grupo < ? OR grupo > ?) GROUP BY grupo")
    .all(sorteoId, ventaDesde, ventaHasta);
  const aparte = !!(conf && conf.activo && conf.modo === 'aparte');
  const sobran = existentes.filter((e) => !(aparte && e.grupo >= conf.desde && e.grupo <= conf.hasta));
  if (estricto) {
    const bloqueadas = sobran.filter((e) => !e.libre).map((e) => e.grupo).sort((a, b) => a - b);
    if (bloqueadas.length) return { error: `No se puede quitar del rango de regalo la(s) carta(s) ${bloqueadas.join(', ')}: ya fueron entregadas o asignadas.` };
  }
  let nuevas = [];
  if (aparte) {
    const yaEstan = new Set(existentes.map((e) => e.grupo));
    // Misma presentación que la venta (individual o combo): la carta de regalo trae sus cartones A, B...
    nuevas = obtenerPlantillas(color, Number(tipoVenta) || 1, conf.desde, conf.hasta).filter((p) => !yaEstan.has(p.carta));
  }
  const insertar = db.prepare("INSERT INTO cartones (numero, color, grid, sorteo_id, grupo, letra, estado, marcados) VALUES (?, ?, ?, ?, ?, ?, 'disponible', '[]')");
  const borrar = db.prepare('DELETE FROM cartones WHERE sorteo_id = ? AND grupo = ?');
  db.transaction(() => {
    sobran.filter((e) => e.libre).forEach((e) => borrar.run(sorteoId, e.grupo));
    nuevas.forEach((p) => insertar.run(p.numero, color, p.grid, sorteoId, p.carta, p.letra));
  })();
  return { agregadas: new Set(nuevas.map((p) => p.carta)).size, quitadas: sobran.filter((e) => e.libre).length };
}

// Cartas (grupos) del rango de regalo totalmente libres, de menor a mayor.
function cartasRegaloLibres(sorteo) {
  const r = rangoRegalo(sorteo);
  if (!r) return [];
  return db
    .prepare("SELECT grupo, MIN(estado = 'disponible') AS libre FROM cartones WHERE sorteo_id = ? AND grupo BETWEEN ? AND ? GROUP BY grupo ORDER BY grupo ASC")
    .all(sorteo.id, r.desde, r.hasta)
    .filter((x) => x.libre === 1)
    .map((x) => x.grupo);
}

function regalosOtorgados(sorteoId) {
  return db.prepare('SELECT COUNT(DISTINCT grupo) c FROM cartones WHERE sorteo_id = ? AND es_regalo > 0').get(sorteoId).c;
}

// Entrega las cartas como regalo: quedan 'pagado' a nombre de la persona, con
// una venta de Bs 0. Debe llamarse dentro de una transacción o por sí sola.
// tipo: 1 = automático, 2 = manual.
function entregarRegalo(sorteo, jugadorId, cartas, tipo) {
  const ids = [];
  const buscar = db.prepare("SELECT id FROM cartones WHERE sorteo_id = ? AND grupo = ? AND estado = 'disponible'");
  const asignar = db.prepare("UPDATE cartones SET estado = 'pagado', owner_id = ?, es_regalo = ?, reservado_en = NULL, marcados = '[]' WHERE id = ?");
  const limpiarDelegados = db.prepare('DELETE FROM cartones_delegados WHERE carton_id = ?');
  const limpiarReclamos = db.prepare("DELETE FROM reclamos WHERE carton_id = ? AND estado != 'valido'");
  const hacer = db.transaction(() => {
    cartas.forEach((carta) => {
      buscar.all(sorteo.id, carta).forEach((c) => {
        limpiarDelegados.run(c.id);
        limpiarReclamos.run(c.id);
        asignar.run(jugadorId, tipo, c.id);
        ids.push(c.id);
      });
    });
    if (ids.length) {
      const numTx = `TX-REGALO-${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`;
      db.prepare(
        `INSERT INTO ventas (numero_transaccion, sorteo_id, cartones_ids, jugador_id, monto, estatus)
         VALUES (?, ?, ?, ?, 0, 'completado')`
      ).run(numTx, sorteo.id, JSON.stringify(ids), jugadorId);
    }
  });
  hacer();
  return ids;
}

// Regalo automático: por cada "cada" cartas PAGADAS (normales) de una persona en
// este sorteo, 1 carta del rango de regalo. Es idempotente: solo entrega lo que
// todavía le corresponde. Devuelve las cartas regaladas ([] si ninguna).
function evaluarRegalosAutomaticos(sorteo, jugadorId) {
  const r = rangoRegalo(sorteo);
  if (!r || !r.cada) return [];
  const pagadas = db
    .prepare("SELECT COUNT(DISTINCT grupo) c FROM cartones WHERE sorteo_id = ? AND owner_id = ? AND estado = 'pagado' AND es_regalo = 0")
    .get(sorteo.id, jugadorId).c;
  const dadas = db
    .prepare('SELECT COUNT(DISTINCT grupo) c FROM cartones WHERE sorteo_id = ? AND owner_id = ? AND es_regalo = 1')
    .get(sorteo.id, jugadorId).c;
  const faltan = Math.floor(pagadas / r.cada) - dadas;
  if (faltan <= 0) return [];
  const elegidas = cartasRegaloLibres(sorteo).slice(0, faltan);
  if (!elegidas.length) return [];
  entregarRegalo(sorteo, jugadorId, elegidas, 1);
  return elegidas;
}

module.exports = { rangoRegalo, enRangoRegalo, leerRegalo, sincronizarCartasRegalo, cartasRegaloLibres, regalosOtorgados, entregarRegalo, evaluarRegalosAutomaticos };
