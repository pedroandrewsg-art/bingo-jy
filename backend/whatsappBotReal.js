// whatsappBotReal.js — Puente App <-> grupo de WhatsApp. Dos modos (setting
// 'whatsapp_bot_modo'), de uno a la vez para que no se pisen entre sí:
//
//  - 'publicar' (por defecto): lo que la admin marca en
//    el panel se PUBLICA en el grupo. Cada número cantado en el panel sale
//    como "🔵 B-7" (cada letra con su color); si lo deshace, se avisa la corrección. SOLO canta los números: no anuncia reclamos ni ganadores. (Antes también publicaba cada
//    bingo validado: nombre, carta y figura. Los mensajes salen
//    en una cola con una pausa corta entre uno y otro (para no inundar el
//    grupo si se marcan varios seguidos).
//  - 'leer' (comportamiento original): escucha el grupo donde la admin canta
//    los números (con prefijo de letra, ej. "B2", "N-32") y los aplica solo en
//    el sorteo en juego, sin tocarlos también en el panel.
//
// Es un canal ADICIONAL, no un reemplazo: si el bot está desconectado, el
// cantador manual del panel sigue funcionando exactamente igual.
//
// Se conecta como "dispositivo vinculado" a la MISMA WhatsApp que ya usa la
// admin (como WhatsApp Web) -- no hace falta un número nuevo.
//
// Usa Baileys (no oficial -- la API oficial de Meta no soporta grupos). Si
// falla al iniciar o se cae, el resto de la app sigue funcionando igual
// (ver el try/catch en server.js que llama a initWhatsappBot).
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestWaWebVersion,
} = require('@whiskeysockets/baileys');
const db = require('./db');
const { r2, BUCKET, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('./r2');
const { agregarNumeroCantado } = require('./routes/sorteos');

const dataDir = process.env.DATA_DIR || __dirname;
const authDir = path.join(dataDir, 'whatsapp-bot-auth');
const R2_AUTH_KEY = 'whatsapp-bot/auth-state.json';

// Mismo mapeo que colLetter() en frontend/app.jsx -- se duplica acá (mundo
// backend, no puede importar del frontend) para poder validar que la letra
// que cantó la admin coincide con el número (ej. rechazar "B47": 47 es G).
const COLOR_LETRA = { B: '🔵', I: '🔴', N: '🟢', G: '🟣', O: '🟡' };
function colLetter(n) {
  if (n <= 15) return 'B';
  if (n <= 30) return 'I';
  if (n <= 45) return 'N';
  if (n <= 60) return 'G';
  return 'O';
}

// La admin canta con prefijo de letra ("B2", "N-32", "g 58", con o sin
// decoración alrededor). Exige UNA sola letra B/I/N/G/O seguida de UN
// número, nada más de dígitos en todo el mensaje -- así charla normal del
// grupo (o un número de teléfono compartido) no dispara nada por accidente.
function parsearNumeroCantado(texto) {
  const m = (texto || '').trim().match(/^\D*([bingoBINGO])[\s.\-:]*?(\d{1,2})\D*$/);
  if (!m) return null;
  const letra = m[1].toUpperCase();
  const numero = Number(m[2]);
  if (numero < 1 || numero > 75) return null;
  if (colLetter(numero) !== letra) return null;
  return numero;
}

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : '';
}

// 'publicar' salvo que se haya elegido explícitamente 'leer'.
function getModo() {
  return getSetting('whatsapp_bot_modo') === 'leer' ? 'leer' : 'publicar';
}

// WhatsApp rechaza (código 405 "Connection Failure", sin mostrar nunca el QR) las conexiones que anuncian una versión
// de WhatsApp Web demasiado vieja, y la que trae Baileys por defecto envejece con el tiempo. Por eso se consulta la
// versión ACTUAL de WhatsApp Web al conectar (se recuerda unas horas) y, si no se pudo consultar, se usa la última
// conocida. Si WhatsApp responde 405 se vuelve a consultar en el siguiente intento.
const VERSION_WA_RESPALDO = [2, 3000, 1056616254];
let versionWa = null;
let versionWaEn = 0;
async function obtenerVersionWa() {
  if (versionWa && Date.now() - versionWaEn < 6 * 60 * 60 * 1000) return versionWa;
  try {
    const r = await Promise.race([
      fetchLatestWaWebVersion(),
      new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('tiempo agotado')), 8000)),
    ]);
    // Si no pudo consultarla, Baileys devuelve su versión de fábrica con isLatest=false: esa no sirve.
    if (r && Array.isArray(r.version) && r.isLatest) {
      versionWa = r.version;
      versionWaEn = Date.now();
      console.log('[whatsappBot] versión de WhatsApp Web:', versionWa.join('.'));
    } else {
      console.log('[whatsappBot] no se pudo consultar la versión actual de WhatsApp Web, se usa la última conocida');
    }
  } catch (e) {
    console.log('[whatsappBot] no se pudo consultar la versión de WhatsApp Web (' + e.message + '), se usa la última conocida');
  }
  return versionWa || VERSION_WA_RESPALDO;
}

let sock = null;
let ioRef = null;
let saveCredsTimer = null;
// Cada initWhatsappBot()/desconectar() sube este contador; un socket solo es
// "vigente" mientras su número de generación siga siendo el actual. Sin esto,
// dos reconexiones solapadas (el retry automático + otro init, o "Desconectar"
// mientras había un retry pendiente) dejaban DOS sockets vivos con las mismas
// credenciales: se pisaban entre sí (428/503 en loop) y el huérfano podía
// volver a escribir las credenciales viejas después de "desvincular", así que
// el número quedaba pegado y no dejaba vincular otro.
let generacion = 0;
let reintentoTimer = null;
// Cuántas reconexiones seguidas sin lograr una conexión estable (ver
// programarReintento y el handler 'open'): si WhatsApp corta la sesión una y
// otra vez (428 "Connection Terminated" en bucle, visto en producción),
// reintentar cada 5 s para siempre solo empeora el bloqueo; se espera cada vez
// más (5 s, 10 s, 20 s... hasta 60 s) y se resetea en cuanto la conexión dura.
let reconexionesSeguidas = 0;
let estableTimer = null;
// QR vencidos seguidos (sin que nadie lo escanee) antes de pausar un bot que nunca se vinculó.
const SESION_NUNCA_VINCULADA = 5;

function matarSocket(s) {
  if (!s) return;
  try { s.ev.removeAllListeners(); } catch (e) { /* no-op */ }
  try { s.end(undefined); } catch (e) { /* no-op */ }
}

// Un solo reintento pendiente a la vez: programar otro cancela el anterior.
function programarReintento(ms) {
  clearTimeout(reintentoTimer);
  const espera = Math.min(ms * 2 ** Math.min(reconexionesSeguidas, 4), 60000);
  reconexionesSeguidas += 1;
  if (espera > ms) console.log(`[whatsappBot] ${reconexionesSeguidas} reconexiones seguidas, esperando ${Math.round(espera / 1000)}s`);
  reintentoTimer = setTimeout(() => {
    if (ioRef) initWhatsappBot(ioRef).catch((e) => console.error('[whatsappBot] error reconectando:', e.message));
  }, espera);
}
// ultimoCorte: por qué se cayó la última conexión (para mostrarlo en el panel cuando el bot no logra conectar).
const estado = { conectado: false, conectando: false, qrDataUrl: null, numero: null, grupos: [], ultimoCorte: null, ultimaPublicacion: null, ultimoRecibido: null, sinDescifrar: 0, ultimoSinDescifrar: null, fallosEnvio: 0 };

function emitirEstado() {
  if (ioRef) ioRef.emit('whatsapp-bot-estado', getEstado());
}

function getEstado() {
  // Si todavía no hay lista de grupos (el pedido de la conexión falló o estaba en espera), se reintenta cuando el admin mira el estado.
  if (estado.conectado && !estado.grupos.length && sock) cargarGrupos().catch(() => {});
  return { ...estado, grupoSeleccionado: getSetting('whatsapp_bot_grupo_id') || '', modo: getModo() };
}

async function streamToString(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

// Empaqueta todos los archivos de credenciales (creds.json + las claves de
// sesión que Baileys va agregando) en un solo objeto JSON y lo sube a R2 --
// mismo motivo que Litestream con bingo.db: Render no tiene disco
// persistente, así que sin esto cada redeploy pediría escanear el QR de
// nuevo. Con debounce (ver programarBackupR2) para no golpear R2 en cada
// evento de credenciales (Baileys los dispara seguido).
async function backupCredencialesAR2() {
  try {
    const archivos = fs.readdirSync(authDir).filter((f) => f.endsWith('.json'));
    const contenido = {};
    archivos.forEach((f) => { contenido[f] = fs.readFileSync(path.join(authDir, f), 'utf8'); });
    await r2.send(new PutObjectCommand({
      Bucket: BUCKET,
      Key: R2_AUTH_KEY,
      Body: JSON.stringify(contenido),
      ContentType: 'application/json',
    }));
  } catch (e) {
    console.error('[whatsappBot] error respaldando credenciales a R2:', e.message);
  }
}

function programarBackupR2() {
  clearTimeout(saveCredsTimer);
  saveCredsTimer = setTimeout(backupCredencialesAR2, 30000);
}

// Si ya hay credenciales locales (proceso que nunca se reinició, o Disk
// persistente) no las pisa. Si no hay nada local (típico post-redeploy en
// Render), intenta bajar el último backup de R2 antes de que Baileys arranque
// -- así no hace falta reescanear el QR después de cada deploy.
async function restaurarCredencialesDesdeR2() {
  fs.mkdirSync(authDir, { recursive: true });
  if (fs.existsSync(path.join(authDir, 'creds.json'))) return;
  try {
    const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET, Key: R2_AUTH_KEY }));
    const texto = await streamToString(obj.Body);
    const contenido = JSON.parse(texto);
    Object.entries(contenido).forEach(([nombre, data]) => {
      fs.writeFileSync(path.join(authDir, nombre), data, 'utf8');
    });
    console.log('[whatsappBot] credenciales restauradas desde R2');
  } catch (e) {
    console.log('[whatsappBot] sin backup en R2 todavía (primera vez que se conecta este bot)');
  }
}

// Async y ESPERADA por quien la llama (ver el close-handler y desconectar()
// más abajo) -- antes el borrado en R2 era "fire and forget" (sin await), así
// que si algo reconectaba enseguida (el retry automático de más abajo, o un
// segundo click en "Desconectar"), restaurarCredencialesDesdeR2() podía
// ganarle la carrera al DELETE y traer de vuelta el backup viejo (ya
// inválido) medio segundo después de haberlo borrado -- el bot quedaba
// "desconectado" en apariencia pero con la MISMA sesión muerta adentro.
async function borrarCredenciales() {
  clearTimeout(saveCredsTimer);
  try {
    fs.rmSync(authDir, { recursive: true, force: true });
  } catch (e) { /* no-op */ }
  try {
    await r2.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: R2_AUTH_KEY }));
  } catch (e) { /* no-op */ }
}

// groupFetchAllParticipating cuenta contra el límite de WhatsApp: pedirlo en CADA reconexión (este bot se reconecta a menudo)
// provocaba "rate-overlimit" cientos de veces y empeoraba los cortes de la sesión. Se pide como mucho una vez cada 2 minutos
// y, si ya hay una lista, solo se refresca cada 30 minutos (el admin solo la usa para elegir el grupo).
// La lista de grupos se guarda en disco y se pide a WhatsApp lo mínimo. Cada reinicio del bot (cada despliegue) pedía la lista de
// nuevo y WhatsApp respondía "rate-overlimit": la lista quedaba VACÍA y no se podía elegir el grupo. Ahora: (1) la última lista
// buena se carga del disco al arrancar y solo se vuelve a pedir pasadas 6 h o con "Actualizar lista"; (2) si WhatsApp dice
// "rate-overlimit" se espera cada vez más (10, 20, 40, 60 min; insistir alarga el bloqueo) y mientras tanto se usa la lista guardada.
const GRUPOS_CACHE = path.join(path.dirname(authDir), 'whatsapp-bot-grupos.json');
let gruposBloqueadoHasta = 0;
let gruposFallosSeguidos = 0;
function guardarEstadoGrupos(lista) {
  try {
    fs.writeFileSync(GRUPOS_CACHE, JSON.stringify({ fecha: Date.now(), grupos: lista || estado.grupos, bloqueadoHasta: gruposBloqueadoHasta, fallos: gruposFallosSeguidos }));
  } catch (e) { /* no-op */ }
}
function leerCacheGrupos() {
  try {
    const c = JSON.parse(fs.readFileSync(GRUPOS_CACHE, 'utf8'));
    if (Array.isArray(c.grupos) && c.grupos.length && !estado.grupos.length) {
      estado.grupos = c.grupos;
      estado.gruposActualizados = new Date(c.fecha).toISOString();
    }
    gruposBloqueadoHasta = Number(c.bloqueadoHasta) || 0;
    gruposFallosSeguidos = Number(c.fallos) || 0;
    return Number(c.fecha) || 0;
  } catch (e) { return 0; }
}
async function consultarGruposConLimite() {
  if (Date.now() < gruposBloqueadoHasta) {
    throw new Error('WhatsApp limitó la consulta de grupos (rate-overlimit); se reintenta sola en ' + Math.ceil((gruposBloqueadoHasta - Date.now()) / 60000) + ' min');
  }
  try {
    const g = await sock.groupFetchAllParticipating();
    gruposFallosSeguidos = 0;
    gruposBloqueadoHasta = 0;
    guardarEstadoGrupos(Object.values(g).map((x) => ({ id: x.id, nombre: x.subject || '(sin nombre)' })));
    return g;
  } catch (e) {
    if (/rate-overlimit/i.test(String(e && e.message))) {
      gruposFallosSeguidos += 1;
      gruposBloqueadoHasta = Date.now() + Math.min(10 * 2 ** (gruposFallosSeguidos - 1), 60) * 60000;
      guardarEstadoGrupos();
    }
    throw e;
  }
}

let ultimaCargaGrupos = leerCacheGrupos();
// No hay límite de cuántos grupos se muestran: salen todos los que WhatsApp devuelve. Pero la lista se guardaba
// hasta 30 min, así que un grupo nuevo (o al que la cuenta entró hace poco) no aparecía; y si WhatsApp respondía con
// error se quedaba la lista vieja sin avisar. Con `forzar` (botón "Actualizar lista") se vuelve a pedir, con un mínimo
// de 1 minuto entre pedidos para no provocar el "rate-overlimit".
async function cargarGrupos(forzar = false) {
  const hace = Date.now() - ultimaCargaGrupos;
  if (hace < (forzar ? 60 * 1000 : 2 * 60 * 1000)) {
    if (forzar) return { error: `Espera ${Math.ceil((60 * 1000 - hace) / 1000)} segundos para volver a actualizar la lista (límite de WhatsApp).` };
    return {};
  }
  if (!forzar && estado.grupos.length && hace < 6 * 60 * 60 * 1000) return {};
  if (!sock || !estado.conectado) return { error: 'El bot no está conectado a WhatsApp.' };
  ultimaCargaGrupos = Date.now();
  try {
    const grupos = await consultarGruposConLimite();
    estado.grupos = Object.values(grupos)
      .map((g) => ({ id: g.id, nombre: g.subject || '(sin nombre)' }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
    estado.gruposActualizados = new Date().toISOString();
    return {};
  } catch (e) {
    console.error('[whatsappBot] error listando grupos:', e.message);
    return { error: `WhatsApp no devolvió la lista de grupos (${e.message}). Se reintenta sola; mientras tanto se usa la última lista guardada.` };
  }
}

async function recargarGrupos() {
  const r = await cargarGrupos(true);
  return { ...r, grupos: estado.grupos, gruposActualizados: estado.gruposActualizados || null };
}

function procesarMensaje(m) {
  if (getModo() !== 'leer') return; // en modo 'publicar' el bot no interpreta lo que se escribe en el grupo
  if (!esMensajePropio(m)) return; // solo cuenta lo que escribe la propia cuenta vinculada (incluye LID)
  const msgId = m.key && m.key.id;
  if (msgId && _waIdsProcesados.has(msgId)) return;
  const grupoId = getSetting('whatsapp_bot_grupo_id');
  if (!grupoId || m.key.remoteJid !== grupoId) return;
  const texto = m.message?.conversation || m.message?.extendedTextMessage?.text || '';
  const numero = parsearNumeroCantado(texto);
  if (numero == null) return;
  agregarNumeroCantado(numero, ioRef);
}

// ---------- ESTABILIDAD ----------
// Si los envíos al grupo fallan dos veces seguidas aunque el bot figure "conectado", la conexión está a medias: se fuerza una
// reconexión en vez de seguir "conectado" y mudo. Como máximo una vez por minuto.
let ultimaReconexionForzada = 0;
function forzarReconexion(motivo) {
  if (!sock || !estado.conectado) return;
  if (Date.now() - ultimaReconexionForzada < 30000) return;
  ultimaReconexionForzada = Date.now();
  estado.fallosEnvio = 0;
  console.log('[whatsappBot] reconexión forzada (' + motivo + ')');
  try { sock.end(new Error('reconexión forzada: ' + motivo)); } catch (e) { /* no-op */ }
}

// Un mensaje de grupo que llega pero no se puede descifrar queda sin texto y el bot "no lo lee": antes no quedaba rastro.
function registrarSiNoSePudoDescifrar(m) {
  try {
    if (m && m.messageStubType === 2 && m.key && String(m.key.remoteJid).endsWith('@g.us')) {
      estado.sinDescifrar += 1;
      estado.ultimoSinDescifrar = new Date().toISOString();
      const ahora = Date.now();
      _waFallosDescifradoTs.push(ahora);
      while (_waFallosDescifradoTs.length && ahora - _waFallosDescifradoTs[0] > 90000) _waFallosDescifradoTs.shift();
      const grupoSel = getSetting('whatsapp_bot_grupo_id');
      if (_waFallosDescifradoTs.length >= 3 && (!grupoSel || m.key.remoteJid === grupoSel)) {
        _waFallosDescifradoTs.length = 0;
        _waGroupMetaCache.clear();
        forzarReconexion('racha de mensajes sin descifrar (Bad MAC)');
      }
      if (estado.sinDescifrar <= 20 || estado.sinDescifrar % 50 === 0) {
        console.log('[whatsappBot] mensaje de grupo SIN DESCIFRAR (#' + estado.sinDescifrar + ', ' + ((m.messageStubParameters && m.messageStubParameters[0]) || '?') + ') fromMe=' + !!m.key.fromMe);
      }
    }
  } catch (e) { /* no-op */ }
}

// ---------- PUBLICAR EN EL GRUPO (modo 'publicar') ----------
// Cola en memoria: un solo envío a la vez. Cada número sale de inmediato; si mientras
// se envía uno se cantan más, TODOS los que estén esperando salen juntos en un solo
// mensaje (una línea por número), así el grupo nunca se va quedando atrás de lo que
// se canta en el panel. Pausa corta (0,5 s) entre envíos. Si el bot está desconectado
// se espera (reintento cada 3 s) y un mensaje que lleva más de 4 min sin poder salir se
// descarta -- un número viejo ya no le sirve a nadie y es mejor que no aparezca de
// golpe cuando vuelva la conexión.
const PAUSA_ENTRE_MENSAJES_MS = 500;
const MAX_MENSAJES_POR_ENVIO = 10;
const CADUCA_MENSAJE_MS = 240000;
const ENVIO_TIMEOUT_MS = 20000;
const MAX_INTENTOS_ENVIO = 5;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
function conTiempoLimite(promesa, ms) {
  let timer;
  const limite = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('WhatsApp no respondió a tiempo')), ms); });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(timer));
}
const cola = [];
let procesandoCola = false;

function encolarMensaje(texto) {
  cola.push({ texto, creado: Date.now() });
  procesarCola();
}

async function procesarCola() {
  if (procesandoCola) return;
  procesandoCola = true;
  try {
    while (cola.length) {
      const item = cola[0];
      if (Date.now() - item.creado > CADUCA_MENSAJE_MS) {
        cola.shift();
        console.log('[whatsappBot] mensaje descartado (no hubo conexión a tiempo):', item.texto);
        continue;
      }
      const grupoId = getSetting('whatsapp_bot_grupo_id');
      if (!grupoId) { cola.length = 0; break; } // sin grupo elegido no hay a dónde publicar
      if (!sock || !estado.conectado) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      // Lo que esté esperando sale junto, en un solo mensaje (ver el comentario de arriba).
      const lote = cola.slice(0, MAX_MENSAJES_POR_ENVIO);
      try {
        await conTiempoLimite(sock.sendMessage(grupoId, { text: lote.map((i) => i.texto).join('\n') }), ENVIO_TIMEOUT_MS);
        cola.splice(0, lote.length);
        estado.ultimaPublicacion = new Date().toISOString();
        estado.fallosEnvio = 0;
      } catch (e) {
        console.error('[whatsappBot] error publicando en el grupo:', e.message);
        // Antes el mensaje se borraba de la cola aunque no hubiera salido (el número se perdía en silencio). Ahora se
        // reintenta con espera creciente (hasta MAX_INTENTOS_ENVIO) y, si falla dos veces seguidas, se reconecta el bot.
        lote.forEach((i) => { i.intentos = (i.intentos || 0) + 1; });
        lote.filter((i) => i.intentos >= MAX_INTENTOS_ENVIO).forEach((i) => {
          cola.splice(cola.indexOf(i), 1);
          console.log('[whatsappBot] mensaje NO enviado al grupo (' + e.message + '):', i.texto);
        });
        estado.fallosEnvio += 1;
        if (estado.fallosEnvio >= 2) forzarReconexion('envíos fallando: ' + e.message);
        await esperar(Math.min(2000 * lote[0].intentos, 10000));
        continue;
      }
      await new Promise((r) => setTimeout(r, PAUSA_ENTRE_MENSAJES_MS));
    }
  } finally {
    procesandoCola = false;
  }
}

// Llamada desde el panel (PUT /sorteos/:id/llamar-numero). `deshecho` = la admin
// destocó un número ya cantado (error de marcado): se avisa la corrección.
function publicarNumeroCantado(numero, { deshecho = false } = {}) {
  if (getModo() !== 'publicar') return false;
  if (!getSetting('whatsapp_bot_grupo_id')) return false;
  // Cada letra con su color en el grupo: 🔵 B, 🔴 I, 🟢 N, 🟣 G, 🟡 O.
  const letra = colLetter(numero);
  const bolilla = `${COLOR_LETRA[letra] || '🎱'} *${letra}-${numero}*`;
  encolarMensaje(deshecho ? `↩️ Se anuló ${bolilla} (error de marcado)` : bolilla);
  return true;
}

// Mensaje de prueba desde Configuración para comprobar que llega al grupo.
async function enviarPrueba() {
  if (!estado.conectado || !sock) throw new Error('El bot no está conectado');
  const grupoId = getSetting('whatsapp_bot_grupo_id');
  if (!grupoId) throw new Error('Elige y guarda un grupo primero');
  await sock.sendMessage(grupoId, { text: '✅ Prueba del bot: aquí se publicarán los números que se canten en el panel.' });
}

// Estados (historias), difusiones y canales: el bot no los usa y le provocaban cortes (ver shouldIgnoreJid en initWhatsappBot).
function ignorarEstadosYDifusiones(jid) {
  return typeof jid === 'string' && (jid.endsWith('@broadcast') || jid.endsWith('@newsletter'));
}

// Los mensajes de "estados" (historias de los contactos de la cuenta) se descartan ANTES de que la librería los procese: ni se
// descifran ni se confirman. WhatsApp cortaba la conexión con "Stream Errored (ack)" (class="status") al confirmarlos.
function descartarMensajesDeEstados(s) {
  try {
    const ws = s.ws;
    const originales = ws.listeners('CB:message');
    ws.removeAllListeners('CB:message');
    ws.on('CB:message', (node) => {
      if (node && node.attrs && node.attrs.from === 'status@broadcast') return;
      originales.forEach((fn) => fn(node));
    });
  } catch (e) {
    console.error('[whatsappBot] no se pudo instalar el filtro de estados:', e.message);
  }
}

// Logger de Baileys: silencioso, salvo para dejar registrado POR QUÉ WhatsApp corta la conexión con "Stream Errored (ack)" (500).
// Guarda los últimos acuses de recibo que envió el bot y, si WhatsApp responde con un error de stream, los imprime junto con el
// nodo de error completo. Así se puede ver exactamente qué acuse rechaza (y corregirlo o reportarlo a Baileys).
const ULTIMOS_ACKS = [];
function crearLoggerDiagnostico() {
  const reemplazo = (k, v) => (v && v.type === 'Buffer' ? '[buffer ' + (v.data ? v.data.length : 0) + 'b]' : (typeof v === 'string' && v.length > 200 ? v.slice(0, 200) + '…' : v));
  const texto = (o, max) => { try { return JSON.stringify(o, reemplazo).slice(0, max); } catch (e) { return String(o).slice(0, max); } };
  const l = {
    level: 'silent',
    child() { return l; },
    trace() {},
    info() {},
    warn() {},
    debug(obj, msg) {
      if (msg === 'sent ack' && obj) { ULTIMOS_ACKS.push({ hora: new Date().toISOString(), recv: obj.recv, sent: obj.sent }); if (ULTIMOS_ACKS.length > 6) ULTIMOS_ACKS.shift(); }
    },
    error(obj, msg) {
      if (typeof msg === 'string' && /stream errored out|failed to ack/.test(msg)) {
        console.log('[whatsappBot] DIAGNÓSTICO ' + msg + ': ' + texto(obj, 2500));
        if (/stream errored out/.test(msg)) console.log('[whatsappBot] DIAGNÓSTICO últimos acuses enviados: ' + texto(ULTIMOS_ACKS, 3000));
      }
    },
  };
  return l;
}


// Cachés en memoria para evitar Bad MAC en grupos y reintentos de descifrado sin golpear rate-overlimit.
const _waRetryMap = new Map();
const msgRetryCounterCache = {
  get: (k) => { const e = _waRetryMap.get(k); if (!e) return undefined; if (e.exp < Date.now()) { _waRetryMap.delete(k); return undefined; } return e.v; },
  set: (k, v) => { _waRetryMap.set(k, { v, exp: Date.now() + 10 * 60 * 1000 }); if (_waRetryMap.size > 500) _waRetryMap.delete(_waRetryMap.keys().next().value); },
  del: (k) => { _waRetryMap.delete(k); },
  flushAll: () => { _waRetryMap.clear(); },
};
const _waGroupMetaCache = new Map();
async function cachedGroupMetadata(jid) {
  const e = _waGroupMetaCache.get(jid);
  if (e && e.exp > Date.now()) return e.v;
  if (!sock) return undefined;
  try {
    const meta = await sock.groupMetadata(jid);
    if (meta) _waGroupMetaCache.set(jid, { v: meta, exp: Date.now() + 5 * 60 * 1000 });
    return meta;
  } catch (err) { return e ? e.v : undefined; }
}
const _waIdsProcesados = new Set();
const _waFallosDescifradoTs = [];
function esMensajePropio(m) {
  if (!m || !m.key) return false;
  if (m.key.fromMe) return true;
  if (!sock || !sock.user) return false;
  const part = String(m.key.participant || '').split(':')[0].split('@')[0];
  if (!part) return false;
  const miId = String(sock.user.id || '').split(':')[0].split('@')[0];
  const miLid = String(sock.user.lid || '').split(':')[0].split('@')[0];
  return (miId && part === miId) || (miLid && part === miLid);
}


// Watchdog para partidas rápidas (números cada <=18s): mientras haya un sorteo 'en_juego'
// en modo 'leer', hace un ping liviano al socket cada 20s; si no responde en 6s el socket
// está zombie y reconecta rápido (2s) sin esperar al backoff largo.
let _waWatchdogTimer = null;
function iniciarWatchdogJuego(miSock, vigente) {
  clearInterval(_waWatchdogTimer);
  _waWatchdogTimer = setInterval(async () => {
    if (!vigente() || !estado.conectado || getModo() !== 'leer') return;
    try {
      const activo = db.prepare("SELECT id FROM sorteos WHERE estatus = 'en_juego' LIMIT 1").get();
      if (!activo) return;
      await Promise.race([
        miSock.query({ tag: 'iq', attrs: { to: '@s.whatsapp.net', type: 'get', xmlns: 'w:p' }, content: [{ tag: 'ping', attrs: {} }] }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('ping timeout 6s')), 6000)),
      ]);
    } catch (e) {
      if (!vigente()) return;
      reconexionesSeguidas = 0;
      if (typeof forzarReconexion === 'function') forzarReconexion('socket zombie en sorteo activo: ' + e.message);
      else try { miSock.end(new Error('socket zombie')); } catch (_) {}
    }
  }, 20000);
}

async function initWhatsappBot(io) {
  ioRef = io;
  const miGen = ++generacion;
  clearTimeout(reintentoTimer);
  estado.conectando = true;
  estado.dormido = false;
  // Cierra la conexión anterior antes de abrir una nueva -- en un reconecte
  // (ej. tras el 515 "restart required" normal, o varios QR seguidos sin
  // escanear) sin esto quedaban dos sockets usando las mismas credenciales
  // en simultáneo por un instante, lo que podía terminar en el "conflict"
  // 401 que WhatsApp manda cuando detecta dos sesiones pisándose.
  matarSocket(sock);
  sock = null;
  await restaurarCredencialesDesdeR2();
  if (miGen !== generacion) return; // llegó un init/desconectar más nuevo mientras esperábamos
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  if (miGen !== generacion) return;
  const version = await obtenerVersionWa();
  if (miGen !== generacion) return;

  const miSock = makeWASocket({
    version,
    auth: state,
    msgRetryCounterCache,
    cachedGroupMetadata,
    logger: crearLoggerDiagnostico(),
    // Los "estados" (historias) y listas de difusión de los contactos de la cuenta llegan a TODOS sus dispositivos vinculados.
    // La librería intenta descifrarlos y confirmarlos y WhatsApp responde con "Stream Errored (ack)" (class="status") cortando
    // la conexión EN PLENA PARTIDA (visto en el log: 9 de 21 cortes). El bot solo usa mensajes de grupo: se descartan antes.
    shouldIgnoreJid: ignorarEstadosYDifusiones,
    printQRInTerminal: false,
    // No se anuncia como "en línea" al conectar: el bot solo LEE el grupo. Si
    // se marca en línea, WhatsApp deja de mandarle notificaciones al celular de
    // la admin mientras el bot esté conectado, y la sesión se vuelve más frágil.
    markOnlineOnConnect: false,
  });
  sock = miSock;
  descartarMensajesDeEstados(miSock);
  // Vigente = sigue siendo EL socket actual. Un socket viejo que todavía
  // emita eventos se ignora (y se cierra) en vez de pelear con el nuevo.
  const vigente = () => miGen === generacion && sock === miSock;

  miSock.ev.on('creds.update', () => {
    if (!vigente()) return; // un socket huérfano nunca debe reescribir credenciales
    saveCreds();
    programarBackupR2();
  });

  miSock.ev.on('connection.update', async (update) => {
    if (!vigente()) { matarSocket(miSock); return; }
    const { connection, lastDisconnect, qr } = update;
    const code = lastDisconnect?.error?.output?.statusCode;
    // Log explícito de cada transición -- este bot conecta/reconecta solo en
    // segundo plano, sin que nadie esté mirando; sin esto, si se queda dando
    // vueltas (ej. reconectando en loop) no hay forma de verlo desde los
    // logs del servidor.
    console.log('[whatsappBot] connection.update:', JSON.stringify({ connection, tieneQr: !!qr, code, motivo: lastDisconnect?.error?.message }));
    if (qr) {
      estado.qrDataUrl = await QRCode.toDataURL(qr);
      clearInterval(_waWatchdogTimer);
      estado.conectado = false;
      estado.conectando = false;
      estado.ultimoCorte = null;
      emitirEstado();
    }
    if (connection === 'open') {
      // Solo cuenta como "conexión estable" (y resetea el backoff) si dura un
      // rato sin cortarse; un open que se cae enseguida no resetea nada.
      clearTimeout(estableTimer);
      estableTimer = setTimeout(() => { reconexionesSeguidas = 0; }, 45000);
      estado.conectado = true;
      iniciarWatchdogJuego(miSock, vigente);
      estado.conectando = false;
      estado.qrDataUrl = null;
      estado.ultimoCorte = null;
      estado.numero = (miSock.user && miSock.user.id) ? miSock.user.id.split(':')[0] : null;
      await cargarGrupos();
      emitirEstado();
    }
    if (connection === 'close') {
      clearTimeout(estableTimer);
      estado.conectado = false;
      estado.conectando = false;
      estado.ultimoCorte = { codigo: code || null, motivo: String(lastDisconnect?.error?.message || ''), hora: new Date().toISOString() };
      // 405: WhatsApp no aceptó la versión anunciada -> en el próximo intento se consulta la versión actual.
      if (code === 405) versionWaEn = 0;
      emitirEstado();
      // OJO con el 500 ("badSession"): WhatsApp lo manda también como error pasajero del servidor ("Stream Errored (ack)"),
      // visto en producción cada ~1 hora con la sesión PERFECTAMENTE válida. Tratarlo como sesión inválida borraba las
      // credenciales y obligaba a escanear el QR de nuevo (y mientras tanto el bot no publicaba ni leía nada). Ahora solo se
      // da por inválida si el 500 se repite muchas veces seguidas sin lograr una conexión estable.
      const sesionInvalida =
        code === DisconnectReason.loggedOut ||
        code === DisconnectReason.forbidden ||
        code === DisconnectReason.multideviceMismatch ||
        (code === DisconnectReason.badSession && reconexionesSeguidas >= 8);
      if (sesionInvalida) {
        // Sesión invalidada -- puede ser un logout real desde el celular, un
        // "conflict" 401 justo después de escanear el QR (WhatsApp rechaza
        // el emparejamiento), o un 403 "forbidden" cuando WhatsApp suspende
        // el número o el bot pierde acceso al grupo (visto en producción:
        // sin este segundo caso, el bot quedaba reintentando cada 5s para
        // siempre con la MISMA sesión ya inválida, sin pedir nunca un QR
        // nuevo -- nadie se enteraba hasta revisar los logs a mano). En
        // cualquiera de los dos casos hay que escanear un QR nuevo -- se
        // borran las credenciales viejas y se pide uno nuevo solo, sin
        // intervención.
        console.log('[whatsappBot] sesión deslogueada/rechazada/suspendida (code ' + code + '), pidiendo un QR nuevo automáticamente');
        await borrarCredenciales();
        // Si mientras borrábamos alguien llamó a desconectar()/init, ese ya
        // se encarga: no programar un segundo init encima.
        if (vigente()) programarReintento(3000);
      } else {
        // Cualquier otro corte (red, WhatsApp reiniciando la conexión, el
        // "restartRequired" 515 que manda WhatsApp como parte normal del
        // primer handshake) se reintenta solo, como ya hace WhatsApp Web en
        // el navegador.
        // Un bot que NUNCA se vinculó solo mostraba QR tras QR, sin parar, para siempre: con ~15 sistemas en el mismo servidor
        // eran decenas de conexiones por minuto desde la misma IP, y WhatsApp empezó a cortar/rechazar también a los bots ya
        // vinculados (428/503/403). Tras varios QR vencidos seguidos se pausa; se retoma al abrir el panel del bot
        // (despertar) o con «Reiniciar conexión».
        if (!(state.creds.me && state.creds.me.id) && reconexionesSeguidas >= SESION_NUNCA_VINCULADA) {
          console.log('[whatsappBot] sin vincular y nadie escaneó el QR: se pausa hasta que se abra el panel del bot');
          estado.dormido = true;
          estado.conectando = false;
          estado.qrDataUrl = null;
          emitirEstado();
          return;
        }
        console.log('[whatsappBot] reconectando en 5s...');
        const enJuegoAhora = (() => { try { return !!db.prepare("SELECT id FROM sorteos WHERE estatus = 'en_juego' LIMIT 1").get(); } catch (e) { return false; } })();
        programarReintento(enJuegoAhora ? 2000 : 5000);
      }
    }
  });

  miSock.ev.on('messages.upsert', ({ messages }) => {
    if (!vigente()) return;
    estado.ultimoRecibido = new Date().toISOString();
    messages.forEach((m) => {
      registrarSiNoSePudoDescifrar(m);
      try { procesarMensaje(m); } catch (e) { console.error('[whatsappBot] error procesando mensaje:', e.message); }
    });
  });

  // Mensajes que llegaron primero sin descifrar (Bad MAC / CIPHERTEXT) y se reenvían descifrados llegan por messages.update.
  miSock.ev.on('messages.update', (updates) => {
    if (!vigente() || !Array.isArray(updates)) return;
    updates.forEach((u) => {
      if (u && u.key && u.update && u.update.message) {
        estado.ultimoRecibido = new Date().toISOString();
        try { procesarMensaje({ key: u.key, message: u.update.message }); } catch (e) { console.error('[whatsappBot] error procesando update:', e.message); }
      }
    });
  });
}

// Cierra la sesión activa y borra credenciales (locales + backup en R2),
// para vincular de cero -- ej. otra WhatsApp, o el número de la admin cambió.
async function desconectar() {
  // Subir la generación invalida cualquier socket o reintento pendiente: así
  // ningún retry programado antes puede levantar un socket viejo encima del
  // nuevo, ni reescribir las credenciales recién borradas.
  generacion++;
  clearTimeout(reintentoTimer);
  const socketActual = sock;
  sock = null;
  if (socketActual) {
    // Saca los listeners del socket viejo ANTES de cerrarlo -- si no, el
    // 'close' que dispara logout() lo agarra el listener de
    // connection.update de más arriba, que AHORA TAMBIÉN reconecta solo
    // (ver el fix del "conflict" 401), y se termina llamando a
    // initWhatsappBot() dos veces casi al mismo tiempo: una acá, y otra
    // desde ese listener -- dos sockets peleándose por las mismas
    // credenciales, la misma causa raíz del bug del iPhone.
    try { socketActual.ev.removeAllListeners(); } catch (e) { /* no-op */ }
    try { await socketActual.logout(); } catch (e) { /* no-op, puede que ya esté cerrada */ }
    try { socketActual.end(undefined); } catch (e) { /* no-op */ }
  }
  await borrarCredenciales();
  estado.conectado = false;
  estado.qrDataUrl = null;
  estado.numero = null;
  estado.grupos = [];
  emitirEstado();
  if (ioRef) initWhatsappBot(ioRef).catch((e) => console.error('[whatsappBot] error reconectando tras desconectar:', e.message));
}

// Retoma un bot que se pausó por no estar vinculado (ver SESION_NUNCA_VINCULADA). Lo llama el panel al abrir el bot.
function despertar() {
  if (!estado.dormido || estado.conectado || estado.conectando || !ioRef) return;
  estado.dormido = false;
  reconexionesSeguidas = 0;
  initWhatsappBot(ioRef).catch((e) => console.error('[whatsappBot] error al despertar el bot:', e.message));
}

module.exports = { despertar, initWhatsappBot, getEstado, desconectar, publicarNumeroCantado, enviarPrueba, recargarGrupos };
