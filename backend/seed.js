// seed.js — Datos de demostración (sorteo activo con cartones a la venta)
const db = require('./db');
const { generateUniqueCards } = require('./cardGenerator');

const CANTIDAD = 100;
const existingSorteo = db.prepare("SELECT * FROM sorteos WHERE estatus = 'activo' LIMIT 1").get();
if (!existingSorteo) {
  const fecha = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 16);
  const info = db
    .prepare(
      `INSERT INTO sorteos (nombre, fecha_hora, rango_desde, rango_hasta, color, tipo_venta, costo, porcentaje_ganancia, patron, estatus, numeros_extraidos, ventas_habilitadas)
       VALUES ('Sorteo de prueba', ?, 1, ?, 'Morado', 1, 1250, 30, 'linea_horizontal', 'activo', '[]', 1)`
    )
    .run(fecha, CANTIDAD);
  const sorteoId = info.lastInsertRowid;
  db.prepare('INSERT INTO sorteo_patrones (sorteo_id, patron, porcentaje, orden) VALUES (?, ?, 100, 0)').run(sorteoId, 'linea_horizontal');
  const grids = generateUniqueCards(CANTIDAD);
  const insert = db.prepare(
    `INSERT INTO cartones (numero, color, grid, sorteo_id, grupo, estado, marcados) VALUES (?, 'Morado', ?, ?, ?, 'disponible', '[]')`
  );
  grids.forEach((grid, i) => {
    insert.run(i + 1, JSON.stringify(grid), sorteoId, i + 1);
  });
  console.log(`Sorteo demo creado (ID ${sorteoId}) con ${CANTIDAD} cartones individuales a Bs 1250 c/u, ventas habilitadas`);
}

console.log('Seed completado.');
