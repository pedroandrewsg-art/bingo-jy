// db.js — Inicialización y esquema de la base de datos SQLite
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const WHATSAPP_LIVE_DEFAULTS = require('./whatsappLiveDefaults');

// En producción (Render), DATA_DIR debe apuntar al disco persistente montado
// (ej. /var/data) para que bingo.db sobreviva a reinicios/deploys. Sin esa
// variable, cae en la carpeta del backend (comportamiento local de siempre).
const dataDir = process.env.DATA_DIR || __dirname;
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'bingo.db'));
db.pragma('journal_mode = WAL');
// Rendimiento: con WAL, synchronous=NORMAL es seguro (y es lo que recomienda Litestream) y escribe mucho más rápido; más caché en memoria
// para no releer de disco las mismas páginas, y espera hasta 5 s si la base está ocupada en vez de fallar.
db.pragma('synchronous = NORMAL');
db.pragma('cache_size = -65536'); // ~64 MB
db.pragma('temp_store = MEMORY');
db.pragma('busy_timeout = 5000');
db.pragma('foreign_keys = ON');

// Migración: el esquema anterior guardaba a los jugadores en `users` (con
// saldo/recargas). Ahora los jugadores son sesiones temporales (jugadores)
// y `users` queda solo para administradores. Si detectamos el esquema
// viejo, se recrean las tablas afectadas desde cero (datos de demo/dev).
const usersInfo = db.prepare("PRAGMA table_info(users)").all();
const isOldSchema = usersInfo.some((c) => c.name === 'saldo');
if (isOldSchema) {
  db.exec(`
    DROP TABLE IF EXISTS ganadores;
    DROP TABLE IF EXISTS ventas;
    DROP TABLE IF EXISTS recargas;
    DROP TABLE IF EXISTS cartones;
    DROP TABLE IF EXISTS sorteos;
    DROP TABLE IF EXISTS users;
  `);
}

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS jugadores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sorteos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha_hora TEXT NOT NULL,
  rango_desde INTEGER NOT NULL,
  rango_hasta INTEGER NOT NULL,
  color TEXT NOT NULL,
  tipo_venta INTEGER NOT NULL DEFAULT 1, -- tamaño del combo: 1,2,3,4
  costo REAL NOT NULL, -- costo por cartón individual
  porcentaje_ganancia REAL NOT NULL,
  modo_premio TEXT NOT NULL DEFAULT 'porcentaje', -- porcentaje (% del premio acumulado) | monto_fijo (Bs fijos por figura) | sin_premio (sin montos definidos)
  patron TEXT NOT NULL, -- linea_horizontal, linea_vertical, diagonal, cruz_x, diamante, cuatro_esquinas, carton_lleno, letra_l, letra_t
  estatus TEXT NOT NULL DEFAULT 'activo', -- activo | en_juego | finalizado
  numeros_extraidos TEXT NOT NULL DEFAULT '[]',
  bola_actual INTEGER,
  ganador_id INTEGER,
  encabezado TEXT NOT NULL DEFAULT '', -- texto libre para el mensaje de WhatsApp
  pie_pagina TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cartones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero INTEGER NOT NULL,
  color TEXT NOT NULL,
  grid TEXT NOT NULL, -- JSON 5x5 (fila x columna B-I-N-G-O), centro = null (LIBRE)
  sorteo_id INTEGER REFERENCES sorteos(id) ON DELETE SET NULL,
  grupo INTEGER, -- número de grupo/combo dentro del sorteo
  estado TEXT NOT NULL DEFAULT 'disponible', -- disponible | vendido (apartado, sin verificar) | pagado (verificado por admin)
  owner_id INTEGER REFERENCES jugadores(id) ON DELETE SET NULL,
  marcados TEXT NOT NULL DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ventas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero_transaccion TEXT UNIQUE NOT NULL,
  sorteo_id INTEGER REFERENCES sorteos(id),
  cartones_ids TEXT NOT NULL, -- JSON array
  jugador_id INTEGER REFERENCES jugadores(id),
  monto REAL NOT NULL,
  fecha TEXT DEFAULT (datetime('now')),
  estatus TEXT NOT NULL DEFAULT 'completado' -- completado | cancelado
);

CREATE TABLE IF NOT EXISTS ganadores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sorteo_id INTEGER REFERENCES sorteos(id),
  jugador_id INTEGER REFERENCES jugadores(id),
  carton_id INTEGER REFERENCES cartones(id),
  patron TEXT,
  premio REAL,
  fecha TEXT DEFAULT (datetime('now')),
  pagado INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sorteo_patrones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sorteo_id INTEGER NOT NULL REFERENCES sorteos(id) ON DELETE CASCADE,
  patron TEXT NOT NULL,
  porcentaje REAL NOT NULL DEFAULT 0, -- % del premio acumulado (modo_premio = 'porcentaje'); suman 100 entre las figuras del sorteo
  monto REAL, -- Bs fijos para esta figura (modo_premio = 'monto_fijo'); NULL en los demás modos
  orden INTEGER NOT NULL DEFAULT 0
);

-- Reclamos de BINGO: el jugador marca su cartón manualmente (ya no hay
-- sorteador automático interno) y cuando su marcado completa una figura se
-- crea un reclamo pendiente que el administrador debe validar o invalidar
-- antes de que cuente como ganador oficial (tabla ganadores).
CREATE TABLE IF NOT EXISTS reclamos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sorteo_id INTEGER NOT NULL REFERENCES sorteos(id),
  carton_id INTEGER REFERENCES cartones(id) ON DELETE SET NULL,
  carton_numero INTEGER, -- snapshot: se conserva aunque el cartón se elimine luego
  jugador_id INTEGER REFERENCES jugadores(id) ON DELETE SET NULL,
  patron TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | valido | invalido
  fecha TEXT DEFAULT (datetime('now'))
);

-- Catálogo persistente: el grid de la Carta N de un color+combo es siempre
-- el mismo entre sorteos (no se regenera al azar cada vez). cartones sigue
-- siendo la instancia por sorteo (estado de venta/marcado); esta tabla es la
-- fuente de verdad del contenido fijo (grid) por color+tipo_venta+carta+letra.
CREATE TABLE IF NOT EXISTS plantillas_cartones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  color TEXT NOT NULL,
  tipo_venta INTEGER NOT NULL,
  carta INTEGER NOT NULL,
  letra TEXT NOT NULL,
  numero INTEGER NOT NULL,
  grid TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_plantillas_unica ON plantillas_cartones(color, tipo_venta, carta, letra);

-- Figuras/patrones ganadores definidos por el admin (además de las fijas de
-- patterns.js), dibujadas a mano sobre una máscara 5x5 y guardadas para
-- reusarse en cualquier sorteo futuro.
CREATE TABLE IF NOT EXISTS patrones_personalizados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  mascara TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Configuración global clave/valor (ej. link del grupo de WhatsApp).
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

-- Marcado del panel de apoyo 1-75, independiente de los cartones del
-- jugador: el panel sirve para llevar la cuenta de qué números ya se
-- cantaron, tenga o no tenga ese número en algún cartón propio — antes solo
-- se podía marcar un número ahí si estaba en al menos un cartón del jugador.
CREATE TABLE IF NOT EXISTS tablero_marcas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jugador_id INTEGER NOT NULL REFERENCES jugadores(id),
  sorteo_id INTEGER NOT NULL REFERENCES sorteos(id),
  numeros TEXT NOT NULL DEFAULT '[]'
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tablero_marcas_unico ON tablero_marcas(jugador_id, sorteo_id);

-- Registro de actividad (auditoria): quien hizo que y cuando. usuario_nombre
-- va duplicado ademas del FK a proposito -- si se borra el usuario admin, el
-- historial no pierde legibilidad (mismo criterio que owner_id en cartones).
-- Login fallido guarda usuario_id NULL (no hay usuario valido todavia) y
-- usuario_nombre con el username que se intento.
CREATE TABLE IF NOT EXISTS logs_actividad (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  categoria TEXT NOT NULL,
  accion TEXT NOT NULL,
  detalle TEXT,
  usuario_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  usuario_nombre TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_logs_actividad_categoria ON logs_actividad(categoria);

-- Biblioteca de sonidos/música propios subidos por el admin (aviso de
-- "cerca de ganar", fanfarria de BINGO, música de tensión). Persistente y
-- separada de 'settings': a diferencia del logo (que se sobreescribe), acá
-- cada subida queda guardada para poder re-seleccionarla más adelante sin
-- volver a subir el archivo.
CREATE TABLE IF NOT EXISTS sound_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  categoria TEXT NOT NULL,
  nombre TEXT NOT NULL,
  url TEXT NOT NULL,
  creado_en TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sound_assets_categoria ON sound_assets(categoria);

-- "Jugar por otra persona": un jugador que no puede estar presente deja que
-- otro marque sus cartas en la sala de juego. No cambia la propiedad (owner_id
-- en cartones sigue siendo quien compró, y por lo tanto quien cobra el
-- premio) -- esto solo habilita a jugador_id a VER/MARCAR ese cartón además
-- del dueño. Un solo delegado activo por cartón (índice único): si alguien
-- más ya lo estaba jugando, el siguiente que lo toma lo reemplaza.
CREATE TABLE IF NOT EXISTS cartones_delegados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  carton_id INTEGER NOT NULL REFERENCES cartones(id) ON DELETE CASCADE,
  jugador_id INTEGER NOT NULL REFERENCES jugadores(id) ON DELETE CASCADE,
  creado_en TEXT DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cartones_delegados_carton ON cartones_delegados(carton_id);

-- "Jugar por otra persona" ya NO da acceso directo: primero queda una
-- solicitud pendiente que el DUEÑO real de esas cartas tiene que aprobar (ver
-- POST/PUT /cartones/solicitudes-delegacion) -- recién ahí se crean las filas
-- de cartones_delegados de arriba. La columna grupos guarda la lista de
-- cartas pedidas como JSON (un jugador puede pedir varias de una sola vez).
-- Una solicitud vieja (aprobada/rechazada) se conserva como historial, no se borra.
CREATE TABLE IF NOT EXISTS solicitudes_delegacion (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sorteo_id INTEGER NOT NULL REFERENCES sorteos(id) ON DELETE CASCADE,
  propietario_id INTEGER NOT NULL REFERENCES jugadores(id) ON DELETE CASCADE,
  solicitante_id INTEGER NOT NULL REFERENCES jugadores(id) ON DELETE CASCADE,
  grupos TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente',
  creado_en TEXT DEFAULT (datetime('now'))
);
`);

// Migración: Bingo JY elimina el catálogo de cartones personalizados
// (imágenes reales subidas a mano) al pasar al modelo de Bingo J&V con
// cartones generados por el sistema (plantillas_cartones). Se limpian las
// referencias y se dropean las dos tablas del catálogo sin tocar cartones,
// ventas, jugadores ni sorteos existentes.
const sorteosColsPre = db.prepare("PRAGMA table_info(sorteos)").all();
const tieneCatalogoCol = sorteosColsPre.some((c) => c.name === 'catalogo_imagenes_id');
const catalogoImagenesExiste = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'catalogos_imagenes'")
  .get();
if (catalogoImagenesExiste || tieneCatalogoCol) {
  db.pragma('foreign_keys = OFF');
  try {
    if (tieneCatalogoCol) {
      db.exec('UPDATE sorteos SET catalogo_imagenes_id = NULL WHERE catalogo_imagenes_id IS NOT NULL');
    }
    db.exec('DROP TABLE IF EXISTS catalogo_imagenes_items');
    db.exec('DROP TABLE IF EXISTS catalogos_imagenes');
    if (tieneCatalogoCol) {
      try {
        db.exec('ALTER TABLE sorteos DROP COLUMN catalogo_imagenes_id');
      } catch (e) {
        // Si SQLite no permite eliminar la columna por restricciones heredadas,
        // el reparador de claves foráneas de abajo crea la tabla vacía para que
        // los INSERT en `sorteos` nunca fallen con «no such table».
        console.warn('[db] no se pudo quitar sorteos.catalogo_imagenes_id (queda en NULL):', e.message);
      }
    }
  } finally {
    db.pragma('foreign_keys = ON');
  }
}
// Reparación: si alguna tabla todavía tiene una clave foránea hacia una tabla que ya no existe (pasa en bases que vienen de otro
// sistema: se borró el catálogo de imágenes pero otra tabla, ej. sorteos.catalogo_imagenes_id o regalo_catalogo_id, sigue apuntando a él), SQLite rechaza
// CUALQUIER inserción en esa tabla con «no such table: main.<tabla>» y no se puede crear ni un sorteo. Se crea la tabla padre vacía:
// con las columnas en NULL la clave foránea se cumple y no se toca ningún dato.
try {
  const tablasExistentes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
  const minusculas = new Set(tablasExistentes.map((n) => n.toLowerCase()));
  const faltantes = new Map();
  tablasExistentes.forEach((tabla) => {
    db.prepare(`PRAGMA foreign_key_list("${tabla.replace(/"/g, '""')}")`).all().forEach((fk) => {
      if (!minusculas.has(String(fk.table).toLowerCase())) faltantes.set(fk.table, fk.to || 'id');
    });
  });
  faltantes.forEach((columna, tabla) => {
    db.exec(`CREATE TABLE IF NOT EXISTS "${String(tabla).replace(/"/g, '""')}" ("${String(columna).replace(/"/g, '""')}" INTEGER PRIMARY KEY)`);
    console.log(`[db] la tabla «${tabla}» no existía y otra tabla apuntaba a ella: se creó vacía para que se puedan crear sorteos`);
  });
} catch (e) {
  console.error('[db] no se pudo revisar las claves foráneas:', e.message);
}

// Migración incremental: agrega columnas nuevas a `sorteos` si la tabla ya
// existía de una versión anterior sin encabezado/pie_pagina.
const sorteosInfo = db.prepare("PRAGMA table_info(sorteos)").all();
// Encabezado de la Lista Completa: manual (texto libre, columna `encabezado`)
// o automático a partir de los datos del sorteo (ver encabezadoSorteo.js).
if (!sorteosInfo.some((c) => c.name === 'encabezado_auto')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN encabezado_auto INTEGER NOT NULL DEFAULT 0");
}
if (!sorteosInfo.some((c) => c.name === 'encabezado')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN encabezado TEXT NOT NULL DEFAULT ''");
}
if (!sorteosInfo.some((c) => c.name === 'pie_pagina')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN pie_pagina TEXT NOT NULL DEFAULT ''");
}
if (!sorteosInfo.some((c) => c.name === 'modo_premio')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN modo_premio TEXT NOT NULL DEFAULT 'porcentaje'");
}
// Interruptor del "Números Cantados" (bola grande + tablero 1-75 que el admin
// usa para ir cantando lo que saca del bombo) — el admin puede no querer
// usarlo en un sorteo puntual (ej. ya tiene su propio sorteador físico
// aparte). DEFAULT 1: el sorteo nuevo lo trae activo, se apaga a mano si no
// se quiere.
if (!sorteosInfo.some((c) => c.name === 'cantador_activo')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN cantador_activo INTEGER NOT NULL DEFAULT 0");
}
// Anuncio por voz (gratis, Web Speech API del navegador del jugador) de cada
// número cantado -- independiente del "cantador_activo" de arriba a propósito:
// el admin puede tener el tablero visual apagado (usa su propio sorteador
// físico) y aun así querer que el bot de WhatsApp siga anunciando por voz.
// DEFAULT 0: es una función nueva, el admin la prende a propósito por sorteo.
if (!sorteosInfo.some((c) => c.name === 'voz_anunciante_activo')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN voz_anunciante_activo INTEGER NOT NULL DEFAULT 0");
}
// "Los usuarios solo marcan lo que el admin anuncia": mientras el cantador
// (panel o bot) está activo, un jugador solo puede MARCAR números que ya se
// cantaron en este sorteo (desmarcar siempre se puede). DEFAULT 1: viene
// marcado; el admin lo apaga con el check del panel si prefiere dejar marcar libre.
if (!sorteosInfo.some((c) => c.name === 'solo_cantados')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN solo_cantados INTEGER NOT NULL DEFAULT 1");
}
// Si las ventas arrancan abiertas o cerradas al crear el sorteo (el admin lo
// elige en el form) — DEFAULT 1 acá es solo para no romper sorteos ya
// existentes al migrar; el default real para sorteos NUEVOS se decide
// explícito en POST /sorteos (ver ahí).
if (!sorteosInfo.some((c) => c.name === 'ventas_habilitadas')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN ventas_habilitadas INTEGER NOT NULL DEFAULT 1");
}
// Cartas de regalo (ver regalos.js): rango reservado de cartas y cada cuántas
// cartas pagadas se regala una. NULL/0 = sin regalos en ese sorteo.
// Una por una: una base que viene de otro sistema puede tener `regalo_activo` pero no el rango (desde/hasta/cada).
{
  const columnasRegalo = new Set(db.prepare('PRAGMA table_info(sorteos)').all().map((c) => c.name));
  if (!columnasRegalo.has('regalo_activo')) db.exec("ALTER TABLE sorteos ADD COLUMN regalo_activo INTEGER NOT NULL DEFAULT 0");
  ['regalo_desde', 'regalo_hasta', 'regalo_cada'].forEach((col) => {
    if (!columnasRegalo.has(col)) db.exec(`ALTER TABLE sorteos ADD COLUMN ${col} INTEGER`);
  });
}
// Cartones asignados por el admin como regalo (sin pasar por /ventas/comprar,
// sin costo): quedan 'pagado' con `es_regalo = 1` y no cuentan como venta.
const cartonesInfoRegalo = db.prepare("PRAGMA table_info(cartones)").all();
if (!cartonesInfoRegalo.some((c) => c.name === 'es_regalo')) {
  db.exec("ALTER TABLE cartones ADD COLUMN es_regalo INTEGER NOT NULL DEFAULT 0");
}
// Nombre opcional para distinguir sorteos que corren en simultáneo (ej. "3pm"
// y "5pm") -- vacío es válido, en ese caso se sigue mostrando "#id · color"
// como siempre. Ver routes/sorteos.js (ya no se limita a un sorteo activo a
// la vez, solo a uno en_juego).
if (!sorteosInfo.some((c) => c.name === 'nombre')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN nombre TEXT NOT NULL DEFAULT ''");
}
// Sorteador automático (ver backend/sorteadorAuto.js): saca bolillas solo, a un ritmo
// aleatorio (configuración global, ver settings 'sorteador_ritmo_min/max'), sin que el
// admin tenga que tocar nada. estado: 'apagado' | 'corriendo' | 'pausado'. Mientras no
// esté 'apagado', el panel manual (PUT /llamar-numero) queda bloqueado para ese sorteo.
if (!sorteosInfo.some((c) => c.name === 'sorteador_auto_estado')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN sorteador_auto_estado TEXT NOT NULL DEFAULT 'apagado'");
}
// Arranque del proceso: cualquier sorteo que haya quedado 'corriendo' (ej. el servidor se
// reinició o se cayó a medio sorteo) NO tiene su setTimeout vivo -- el estado guardado
// mentiría. Se fuerza a 'pausado' para que el admin decida a mano si retoma, en vez de que
// el sorteador se quede "corriendo" en la base de datos sin estar corriendo de verdad.
db.exec("UPDATE sorteos SET sorteador_auto_estado = 'pausado' WHERE sorteador_auto_estado = 'corriendo'");
// Panel manual 1-75 bloqueado: evita marcar un número por error; solo canta el sorteador automático.
if (!sorteosInfo.some((c) => c.name === 'panel_bloqueado')) {
  db.exec("ALTER TABLE sorteos ADD COLUMN panel_bloqueado INTEGER NOT NULL DEFAULT 0");
}

// Migración incremental: agrega `monto` (premio fijo en Bs por figura) a
// `sorteo_patrones` si la tabla ya existía de una versión anterior sin esa
// columna (antes solo se soportaba porcentaje del premio acumulado).
const sorteoPatronesInfo = db.prepare("PRAGMA table_info(sorteo_patrones)").all();
if (!sorteoPatronesInfo.some((c) => c.name === 'monto')) {
  db.exec("ALTER TABLE sorteo_patrones ADD COLUMN monto REAL");
}
// Migración incremental: `cerrada` marca que una figura ya no acepta más
// ganadores (el admin la cierra a mano tras juntar todos los bingos
// simultáneos de esa figura). Antes, una figura se consideraba "cerrada" en
// cuanto tenía UN ganador, lo que impedía validar 2+ bingos legítimos de la
// misma figura — ahora eso lo decide el admin explícitamente.
if (!sorteoPatronesInfo.some((c) => c.name === 'cerrada')) {
  db.exec("ALTER TABLE sorteo_patrones ADD COLUMN cerrada INTEGER NOT NULL DEFAULT 0");
}
// `cierre_pospuesto`: el admin contestó "No, esperar más bingos" al aviso "¿cerrar esta figura?". Se limpia solo
// cuando se valida otro ganador de esa figura (ahí vuelve a preguntar).
if (!sorteoPatronesInfo.some((c) => c.name === 'cierre_pospuesto')) {
  db.exec("ALTER TABLE sorteo_patrones ADD COLUMN cierre_pospuesto INTEGER NOT NULL DEFAULT 0");
}
// Migración incremental: `activa_tras` guarda el patron (si lo hay) del que
// depende esta figura para volverse jugable -- hoy solo la usa "Picado"
// (Cartón Lleno extra, jugado después de que el Cartón Lleno original ya
// tenga ganador). NULL = figura normal, sin dependencia.
if (!sorteoPatronesInfo.some((c) => c.name === 'activa_tras')) {
  db.exec("ALTER TABLE sorteo_patrones ADD COLUMN activa_tras TEXT");
}

// Migración incremental: agrega `letra` (A/B/C/D dentro de su carta/combo) a
// `cartones` si la tabla ya existía de una versión anterior sin esa columna.
const cartonesInfo = db.prepare("PRAGMA table_info(cartones)").all();
if (!cartonesInfo.some((c) => c.name === 'letra')) {
  db.exec("ALTER TABLE cartones ADD COLUMN letra TEXT");
}

// Migración incremental: `reservado_en` en `cartones` — momento exacto en
// que un cartón pasó a 'vendido' (apartado, ver routes/ventas.js), usado
// por liberarPendientes.js para saber cuánto tiempo lleva esperando su
// verificación de pago. NULL a propósito para cartones ya 'vendido' antes
// de esta migración (nunca se auto-liberan retroactivamente sin una fecha
// real de referencia) — solo los apartados DESPUÉS de este cambio quedan
// sujetos al temporizador.
if (!cartonesInfo.some((c) => c.name === 'reservado_en')) {
  db.exec("ALTER TABLE cartones ADD COLUMN reservado_en TEXT");
}

// Suscripciones a notificaciones push (Web Push) por dispositivo del
// jugador -- ver recordatorioPago.js, que envía el recordatorio de pago
// (settings.recordatorio_pago_activo) a cada jugador con cartones
// pendientes que tenga al menos una suscripción acá. Un mismo jugador
// puede tener varias filas (un celular, una compu, etc.) -- endpoint es
// único por navegador/dispositivo, así resuscribirse desde el mismo
// actualiza la fila en vez de duplicarla.
db.exec(`
CREATE TABLE IF NOT EXISTS push_subscripciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jugador_id INTEGER NOT NULL REFERENCES jugadores(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_push_subs_jugador ON push_subscripciones(jugador_id);
`);

// Migración incremental: `jugado_por_id`/`jugado_por_nombre` en `reclamos` y
// `ganadores` -- snapshot de quién estaba jugando el cartón (si era distinto
// del dueño) en el momento exacto del reclamo/premio. Es snapshot y no un
// JOIN en vivo contra cartones_delegados a propósito: la delegación se puede
// soltar después y el historial no debe cambiar retroactivamente.
const reclamosInfo = db.prepare("PRAGMA table_info(reclamos)").all();
if (!reclamosInfo.some((c) => c.name === 'firma')) {
  // Marcas (solo las cantadas) con las que se hizo el reclamo: un reclamo invalidado solo bloquea a ese cartón mientras
  // sus marcas sean las mismas; si cambian (p. ej. se anuló un número cantado por error), puede reclamar de nuevo.
  db.exec('ALTER TABLE reclamos ADD COLUMN firma TEXT');
}
if (!reclamosInfo.some((c) => c.name === 'jugado_por_id')) {
  db.exec("ALTER TABLE reclamos ADD COLUMN jugado_por_id INTEGER");
  db.exec("ALTER TABLE reclamos ADD COLUMN jugado_por_nombre TEXT");
}
const ganadoresInfo = db.prepare("PRAGMA table_info(ganadores)").all();
if (!ganadoresInfo.some((c) => c.name === 'jugado_por_id')) {
  db.exec("ALTER TABLE ganadores ADD COLUMN jugado_por_id INTEGER");
  db.exec("ALTER TABLE ganadores ADD COLUMN jugado_por_nombre TEXT");
}
// Marcado automático: cuando se canta un número, se marca solo en los
// cartones de quienes tengan esto activado -- ver marcarNumeroAutomatico en
// routes/cartones.js. Activado por defecto (como en Bingo Prime): el jugador que
// prefiere tocar sus cartones a mano puede apagarlo.
const jugadoresInfo = db.prepare("PRAGMA table_info(jugadores)").all();
if (!jugadoresInfo.some((c) => c.name === 'marcado_automatico')) {
  db.exec("ALTER TABLE jugadores ADD COLUMN marcado_automatico INTEGER NOT NULL DEFAULT 1");
}

// ---- Bingo J&V pasa a ser un sistema AUTOMATIZADO (sorteador, sala de juego en vivo, bot) ----
// Estas dos columnas ya existían con DEFAULT 0 (cuando no había automatización) y SQLite no deja cambiar un DEFAULT,
// así que dos triggers hacen que todo lo NUEVO nazca activado (el cantador de cada sorteo y el marcado automático de
// cada jugador, como en Bingo Prime). Lo que ya existía se activa una sola vez (marca 'automatizado_v1').
db.exec('CREATE TRIGGER IF NOT EXISTS trg_sorteos_cantador_on AFTER INSERT ON sorteos BEGIN UPDATE sorteos SET cantador_activo = 1 WHERE id = NEW.id; END;');
db.exec('CREATE TRIGGER IF NOT EXISTS trg_jugadores_marcado_auto_on AFTER INSERT ON jugadores BEGIN UPDATE jugadores SET marcado_automatico = 1 WHERE id = NEW.id; END;');
if (!db.prepare("SELECT 1 FROM settings WHERE key = 'automatizado_v1'").get()) {
  db.exec("UPDATE sorteos SET cantador_activo = 1 WHERE estatus = 'activo'");
  db.exec('UPDATE jugadores SET marcado_automatico = 1');
  db.prepare("INSERT INTO settings (key, value) VALUES ('automatizado_v1', '1')").run();
}

// Backfill: sorteos creados antes de soportar múltiples figuras no tienen
// filas en sorteo_patrones. Se les asigna su única figura original al 100%.
const sorteosSinFiguras = db
  .prepare(`SELECT id, patron FROM sorteos WHERE id NOT IN (SELECT DISTINCT sorteo_id FROM sorteo_patrones)`)
  .all();
if (sorteosSinFiguras.length) {
  const insertFigura = db.prepare(
    `INSERT INTO sorteo_patrones (sorteo_id, patron, porcentaje, orden) VALUES (?, ?, 100, 0)`
  );
  const tx = db.transaction((rows) => rows.forEach((s) => insertFigura.run(s.id, s.patron)));
  tx(sorteosSinFiguras);
}

// Seed admin por defecto si no existe ningún usuario
const userCount = db.prepare('SELECT COUNT(*) c FROM users').get().c;
if (userCount === 0) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare(`INSERT INTO users (username, password, role) VALUES (?, ?, 'admin')`).run('admin', hash);
  console.log('Usuario admin creado -> usuario: admin / clave: admin123');
}

// Seed de configuración por defecto (link del grupo de WhatsApp, editable
// luego por el admin desde el panel de Configuración).
const whatsappSetting = db.prepare("SELECT value FROM settings WHERE key = 'whatsapp_link'").get();
if (!whatsappSetting) {
  db.prepare("INSERT INTO settings (key, value) VALUES ('whatsapp_link', '')").run();
}

// Seed de los textos/emoji configurables del módulo "WhatsApp Live" — solo si
// la clave no existe todavía, para no pisar un valor (incluso vacío) que un
// admin ya haya guardado a propósito.
const insertSettingSiFalta = db.prepare(
  'INSERT INTO settings (key, value) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = ?)'
);
Object.entries(WHATSAPP_LIVE_DEFAULTS).forEach(([key, valor]) => insertSettingSiFalta.run(key, valor, key));
insertSettingSiFalta.run('login_subtitle', 'Consulta tus cartas y juégalas', 'login_subtitle');
// Bingo JY (modelo J&V) no vende en línea: si quedó un texto inicial viejo, se actualiza (un texto propio del admin no se toca).
db.prepare("UPDATE settings SET value = 'Consulta tus cartas y juégalas' WHERE key = 'login_subtitle' AND value IN ('Compra tus cartones y juega en vivo', '75 bolillas · en tiempo real')").run();

// Minutos de espera antes de liberar automáticamente un cartón 'vendido'
// (apartado, sin pago verificado) — ver liberarPendientes.js. '0' (default)
// = desactivado, nunca libera solo.
insertSettingSiFalta.run('liberacion_pendientes_minutos', '0', 'liberacion_pendientes_minutos');

// Recordatorio de pago (notificación push + voz) a jugadores con cartones
// pendientes — ver recordatorioPago.js. Desactivado por defecto.
insertSettingSiFalta.run('recordatorio_pago_activo', '0', 'recordatorio_pago_activo');
insertSettingSiFalta.run('recordatorio_pago_texto', 'Recuerde enviar el pago de sus cartones', 'recordatorio_pago_texto');

// Seed de la selección de sonido/música por categoría. Los avisos (alerta,
// fanfarria) arrancan con el preset por defecto para no cambiar el
// comportamiento de siempre; la música de tensión arranca apagada porque es
// la más intrusiva de las tres — el admin la prende a mano si la quiere.
insertSettingSiFalta.run('sonido_alerta_sel', 'preset:arpegio', 'sonido_alerta_sel');
insertSettingSiFalta.run('sonido_fanfarria_sel', 'preset:fanfarria', 'sonido_fanfarria_sel');
insertSettingSiFalta.run('sonido_musica_sel', 'off', 'sonido_musica_sel');
// Frecuencia de la música de tensión: 'continuo' (suena todo el tiempo que
// haya tensión, comportamiento original), 'una_vez' (un solo disparo al
// entrar en tensión) o 'duracion' (disparo de sonido_musica_duracion_seg
// segundos fijos).
insertSettingSiFalta.run('sonido_musica_modo', 'continuo', 'sonido_musica_modo');
insertSettingSiFalta.run('sonido_musica_duracion_seg', '8', 'sonido_musica_duracion_seg');

// Figuras del sistema ocultas por el admin (ver patterns.js: listSystemPatterns/
// setSystemPatternVisible) -- JSON de keys, ej. '["letra_l","letra_t"]'.
insertSettingSiFalta.run('patrones_sistema_ocultos', '[]', 'patrones_sistema_ocultos');

// Copia de las marcas del cartón ganador al momento de ganar: cada figura arranca una ronda de
// cero (se borran las marcas), pero el ganador sigue mostrándose con su cartón completo.
const ganadoresInfoMarcas = db.prepare('PRAGMA table_info(ganadores)').all();
if (!ganadoresInfoMarcas.some((c) => c.name === 'marcados')) {
  db.exec('ALTER TABLE ganadores ADD COLUMN marcados TEXT');
}

// ---- Pago móvil con comprobante (Bingo J&V) ----
// Al apartar, el jugador ve los datos de pago móvil y tiene `minutos_para_pagar`
// para adjuntar el comprobante; si no lo hace, las cartas se liberan solas (ver
// liberarPendientes.js). Con el comprobante adjunto las cartas quedan a su nombre
// "en revisión" hasta que el admin verifique el pago.
const ventasInfo = db.prepare('PRAGMA table_info(ventas)').all();
if (!ventasInfo.some((c) => c.name === 'resolucion')) {
  db.exec('ALTER TABLE ventas ADD COLUMN resolucion TEXT'); // verificada | rechazada | vencida
  db.exec('ALTER TABLE ventas ADD COLUMN resolucion_motivo TEXT');
  db.exec('ALTER TABLE ventas ADD COLUMN aviso_visto INTEGER NOT NULL DEFAULT 1'); // 0 = el jugador aún no vio el aviso
  db.exec('ALTER TABLE ventas ADD COLUMN resuelta_en TEXT'); // cuándo se aprobó/rechazó/venció (el comprobante se borra 24 h después)
}
if (!ventasInfo.some((c) => c.name === 'referencia')) {
  db.exec('ALTER TABLE ventas ADD COLUMN referencia TEXT'); // últimos 4 dígitos de la referencia del pago móvil (obligatorio al enviar el comprobante)
}
if (!ventasInfo.some((c) => c.name === 'comprobante')) {
  db.exec('ALTER TABLE ventas ADD COLUMN comprobante TEXT'); // URL del comprobante (/uploads/comprobantes/...)
  db.exec('ALTER TABLE ventas ADD COLUMN comprobante_en TEXT');
}
// Huella SHA-256 del comprobante: detecta capturas reutilizadas (o ya rechazadas). NO se borra nunca, aunque la imagen sí se borre a las 24 h.
if (!ventasInfo.some((c) => c.name === 'comprobante_hash')) {
  db.exec('ALTER TABLE ventas ADD COLUMN comprobante_hash TEXT');
}
db.exec('CREATE INDEX IF NOT EXISTS idx_ventas_comprobante_hash ON ventas(comprobante_hash) WHERE comprobante_hash IS NOT NULL');
// 1 = al jugador se le SUMARON cartas a esta compra después de apartar la primera (ver POST /ventas/comprar): el admin lo ve al verificar.
if (!ventasInfo.some((c) => c.name === 'sumada')) {
  db.exec('ALTER TABLE ventas ADD COLUMN sumada INTEGER NOT NULL DEFAULT 0');
}
const cartonesInfoVenta = db.prepare('PRAGMA table_info(cartones)').all();
if (!cartonesInfoVenta.some((c) => c.name === 'venta_id')) {
  db.exec('ALTER TABLE cartones ADD COLUMN venta_id INTEGER'); // compra del jugador que apartó el cartón (NULL = lo asignó el admin)
}
insertSettingSiFalta.run('minutos_para_pagar', '5', 'minutos_para_pagar');
['pago_movil_banco', 'pago_movil_telefono', 'pago_movil_cedula', 'pago_movil_titular', 'pago_movil_notas'].forEach((k) => insertSettingSiFalta.run(k, '', k));

// Segundo sorteo en venta para una fecha posterior sin confundir a los jugadores:
//  - minutos_pago: tiempo para pagar propio de ESTE sorteo (NULL = el general de Configuración).
//  - sala_activa: 1 = las cartas de este sorteo se juegan en la «Sala de Juego» de los jugadores; 0 = el jugador las compra y
//    ve su estado de pago, pero no aparecen en la sala hasta que el administrador activa el sorteo. Los sorteos que ya
//    existían quedan activos (nada cambia hasta que haya un segundo sorteo).
const sorteosInfoSala = db.prepare('PRAGMA table_info(sorteos)').all();
if (!sorteosInfoSala.some((c) => c.name === 'minutos_pago')) db.exec('ALTER TABLE sorteos ADD COLUMN minutos_pago INTEGER');
if (!sorteosInfoSala.some((c) => c.name === 'sala_activa')) db.exec('ALTER TABLE sorteos ADD COLUMN sala_activa INTEGER NOT NULL DEFAULT 1');

// Chupi: a los N números cantados (chupi_bolas, normalmente 15), todo cartón en juego que NO tenga ninguno de esos N números gana el
// chupi. El premio es un monto fijo (chupi_monto, en Bs) que se reparte en partes iguales entre los cartones ganadores. Se revisa una
// sola vez, cuando sale la bola N, y queda guardado en chupi_resultado (JSON). Ver chupi.js.
const sorteosInfoChupi = db.prepare('PRAGMA table_info(sorteos)').all();
if (!sorteosInfoChupi.some((c) => c.name === 'chupi_activo')) db.exec('ALTER TABLE sorteos ADD COLUMN chupi_activo INTEGER NOT NULL DEFAULT 0');
if (!sorteosInfoChupi.some((c) => c.name === 'chupi_bolas')) db.exec('ALTER TABLE sorteos ADD COLUMN chupi_bolas INTEGER NOT NULL DEFAULT 15');
if (!sorteosInfoChupi.some((c) => c.name === 'chupi_monto')) db.exec('ALTER TABLE sorteos ADD COLUMN chupi_monto REAL NOT NULL DEFAULT 0');
if (!sorteosInfoChupi.some((c) => c.name === 'chupi_resultado')) db.exec('ALTER TABLE sorteos ADD COLUMN chupi_resultado TEXT');

// ---------------------------------------------------------------------------
// ÍNDICES (rendimiento). Sin ellos cada consulta por sorteo, por jugador o por carta recorría TODA la tabla de cartones (que crece con cada
// sorteo y nunca se borra): la lista de sorteos y la de jugadores se ponían lentísimas con el tiempo. No cambian ningún dato.
// ---------------------------------------------------------------------------
[
  'CREATE INDEX IF NOT EXISTS idx_cartones_sorteo_grupo ON cartones(sorteo_id, grupo)',
  'CREATE INDEX IF NOT EXISTS idx_cartones_sorteo_estado ON cartones(sorteo_id, estado)',
  'CREATE INDEX IF NOT EXISTS idx_cartones_sorteo_numero ON cartones(sorteo_id, numero)',
  'CREATE INDEX IF NOT EXISTS idx_cartones_owner ON cartones(owner_id)',
  'CREATE INDEX IF NOT EXISTS idx_ventas_jugador ON ventas(jugador_id, estatus)',
  'CREATE INDEX IF NOT EXISTS idx_ventas_sorteo ON ventas(sorteo_id, estatus)',
  'CREATE INDEX IF NOT EXISTS idx_ganadores_sorteo ON ganadores(sorteo_id)',
  'CREATE INDEX IF NOT EXISTS idx_ganadores_carton ON ganadores(carton_id)',
  'CREATE INDEX IF NOT EXISTS idx_ganadores_jugador ON ganadores(jugador_id)',
  'CREATE INDEX IF NOT EXISTS idx_reclamos_sorteo_estado ON reclamos(sorteo_id, estado)',
  'CREATE INDEX IF NOT EXISTS idx_reclamos_carton ON reclamos(carton_id)',
  'CREATE INDEX IF NOT EXISTS idx_sorteo_patrones_sorteo ON sorteo_patrones(sorteo_id)',
  'CREATE INDEX IF NOT EXISTS idx_cartones_delegados_jugador ON cartones_delegados(jugador_id)',
  'CREATE INDEX IF NOT EXISTS idx_jugadores_whatsapp ON jugadores(whatsapp)',
].forEach((sql) => { try { db.exec(sql); } catch (e) { console.error('[db] índice no creado:', e.message); } });
try { db.exec('PRAGMA optimize'); } catch (e) { /* solo mejora estadísticas */ }

module.exports = db;
