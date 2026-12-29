// server.js — Punto de entrada del backend
require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');

const authRoutes = require('./routes/auth');
const { router: sorteosRoutes } = require('./routes/sorteos');
const { router: cartonesRoutes } = require('./routes/cartones');
const ventasRoutes = require('./routes/ventas');
const jugadoresRoutes = require('./routes/jugadores');
const patronesPersonalizadosRoutes = require('./routes/patronesPersonalizados');
const settingsRoutes = require('./routes/settings');
const logsRoutes = require('./routes/logs');
const pushRoutes = require('./routes/push');
const { attachSockets } = require('./sockets');
const { initWhatsappBot } = require('./whatsappBot');
const { iniciarLiberadorPendientes } = require('./liberarPendientes');
const { iniciarRecordatorioPago } = require('./recordatorioPago');
const { r2, BUCKET, GetObjectCommand } = require('./r2');

const app = express();

// Panel de Control: suspensión remota y mensajes emergentes (ver PanelControlSistemas).
const control = require('./controlCliente');
app.use(control.middleware());
control.iniciar();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
app.set('io', io);

const dataDir = process.env.DATA_DIR || __dirname;
const uploadsDir = path.join(dataDir, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

// Comprime (gzip) el JS/HTML/CSS y las respuestas JSON: app.js pesa ~470 KB y sin esto viaja entero por la red del celular.
app.use(require('compression')({ threshold: 1024 }));
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(uploadsDir));

// El logo se guarda en Cloudflare R2 (ver routes/settings.js). Si no está en
// disco local (siempre el caso en producción), se sirve proxy-eando el objeto.
app.get('/uploads/logo/:filename', async (req, res) => {
  try {
    const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET, Key: `logo/${req.params.filename}` }));
    res.set('Content-Type', obj.ContentType || 'application/octet-stream');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    obj.Body.pipe(res);
  } catch (err) {
    res.status(404).end();
  }
});

// Comprobantes de pago móvil de las compras (ver routes/ventas.js). En local (sin R2)
// se guardan en disco y los sirve express.static de arriba; en producción, desde R2.
app.get('/uploads/comprobantes/:filename', async (req, res) => {
  try {
    const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET, Key: `comprobantes/${req.params.filename}` }));
    res.set('Content-Type', obj.ContentType || 'application/octet-stream');
    res.set('Cache-Control', 'private, max-age=86400');
    obj.Body.pipe(res);
  } catch (err) {
    res.status(404).end();
  }
});

// Mismo esquema que el logo, para la imagen de fondo del cartón (ver
// routes/settings.js -> POST /settings/carton-fondo).
app.get('/uploads/carton-fondo/:filename', async (req, res) => {
  try {
    const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET, Key: `carton-fondo/${req.params.filename}` }));
    res.set('Content-Type', obj.ContentType || 'application/octet-stream');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    obj.Body.pipe(res);
  } catch (err) {
    res.status(404).end();
  }
});

// Mismo esquema que el logo, para los sonidos/música propios subidos por el
// admin (ver routes/settings.js -> POST /settings/sounds/upload).
app.get('/uploads/sound/:categoria/:filename', async (req, res) => {
  try {
    const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET, Key: `sound/${req.params.categoria}/${req.params.filename}` }));
    res.set('Content-Type', obj.ContentType || 'application/octet-stream');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    obj.Body.pipe(res);
  } catch (err) {
    res.status(404).end();
  }
});

const frontendDir = path.join(__dirname, '../frontend');
const fallbackLogoFile = path.join(frontendDir, 'logo.png');

function escapeHtmlAttr(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getPublicOrigin(req) {
  const xfProto = (req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const hostHeader = req.get('host') || 'localhost';
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(hostHeader);
  const proto = xfProto || (isLocal ? req.protocol : 'https');
  return `${proto}://${hostHeader}`;
}

function getActiveLogoPath() {
  try {
    const db = require('./db');
    const fila = db.prepare("SELECT value FROM settings WHERE key = 'logo_path'").get();
    return (fila && fila.value) ? fila.value.trim() : '';
  } catch (e) {
    return '';
  }
}

// Sirve siempre el logo actual configurado en el panel (desde disco local o R2) en
// /logo.png y /favicon.ico, con respaldo en frontend/logo.png (Bingo JY). Así ningún
// navegador, acceso directo, notificación o caché de enlace muestra un logo viejo.
async function serveActiveLogo(req, res) {
  const logoPath = getActiveLogoPath();
  if (logoPath.startsWith('/uploads/logo/')) {
    const filename = path.basename(logoPath);
    if (filename && filename === logoPath.slice('/uploads/logo/'.length)) {
      const localFile = path.join(uploadsDir, 'logo', filename);
      if (fs.existsSync(localFile)) {
        res.set('Cache-Control', 'no-cache');
        return res.sendFile(localFile);
      }
      try {
        const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET, Key: `logo/${filename}` }));
        res.set('Content-Type', obj.ContentType || 'image/png');
        res.set('Cache-Control', 'no-cache');
        return obj.Body.pipe(res);
      } catch (e) {
        // Si R2 falla o no está configurado, cae al logo estático de Bingo JY.
      }
    }
  }
  res.set('Cache-Control', 'no-cache');
  return res.sendFile(fallbackLogoFile);
}

app.get(['/logo.png', '/favicon.ico'], serveActiveLogo);

// Sirve la página principal inyectando el logo configurado (favicon, vista previa
// Open Graph para WhatsApp/Facebook y logo inicial en JS sin parpadeo).
function serveIndexHtml(req, res) {
  try {
    const db = require('./db');
    const logoConfig = getActiveLogoPath();
    const logoRel = logoConfig || '/logo.png';
    const subRow = db.prepare("SELECT value FROM settings WHERE key = 'login_subtitle'").get();
    const subtitle = (subRow && subRow.value && subRow.value.trim()) || 'Consulta tus cartas y juégalas en Bingo JY.';
    const origin = getPublicOrigin(req);
    const logoAbs = logoRel.startsWith('http') ? logoRel : origin + logoRel;
    const pageUrl = origin + req.originalUrl;
    const safeLogoRel = escapeHtmlAttr(logoRel);
    const safeLogoAbs = escapeHtmlAttr(logoAbs);
    const safeDesc = escapeHtmlAttr(subtitle);
    const safeUrl = escapeHtmlAttr(pageUrl);
    const logoJson = JSON.stringify(logoConfig).replace(/</g, '\\u003c');

    const html = fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8')
      .replace('<meta name="description" content="Consulta tus cartas y juégalas en Bingo JY." />', () => `<meta name="description" content="${safeDesc}" />`)
      .replace('<link rel="icon" href="/logo.png" />', () => `<link rel="icon" href="${safeLogoRel}" />`)
      .replace('<link rel="apple-touch-icon" href="/logo.png" />', () => `<link rel="apple-touch-icon" href="${safeLogoRel}" />`)
      .replace('<meta property="og:description" content="Consulta tus cartas y juégalas en Bingo JY." />', () => `<meta property="og:description" content="${safeDesc}" />`)
      .replace('<meta property="og:image" content="/logo.png" />', () => `<meta property="og:image" content="${safeLogoAbs}" />`)
      .replace('<meta property="og:url" content="/" />', () => `<meta property="og:url" content="${safeUrl}" />`)
      .replace('<meta name="twitter:description" content="Consulta tus cartas y juégalas en Bingo JY." />', () => `<meta name="twitter:description" content="${safeDesc}" />`)
      .replace('<meta name="twitter:image" content="/logo.png" />', () => `<meta name="twitter:image" content="${safeLogoAbs}" />`)
      .replace('window.__BINGO_INITIAL_LOGO__ = "";', () => `window.__BINGO_INITIAL_LOGO__ = ${logoJson};`);

    res.set('Cache-Control', 'no-cache').type('html').send(html);
  } catch (e) {
    res.set('Cache-Control', 'no-cache').sendFile(path.join(frontendDir, 'index.html'));
  }
}

app.get(['/', '/index.html'], serveIndexHtml);

// La página y su código (index.html, app.js...) se sirven con "no-cache": el navegador siempre pregunta si hay
// una versión nueva (si no cambió, el servidor responde 304 sin reenviar nada). Sin esto, el celular podía
// quedarse con un app.js viejo en caché después de una actualización.
app.use(express.static(frontendDir, {
  index: false,
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/.test(filePath)) res.set('Cache-Control', 'no-cache');
  },
}));

// Página de invitación al grupo de WhatsApp (para el enlace de la publicidad de Facebook): /grupo
// Se arma al pedirla para poner el logo del sistema (el subido en Configuración) y las URLs completas de la vista previa
// que muestran Facebook y WhatsApp al compartir el enlace.
app.get('/grupo', (req, res) => {
  try {
    const db = require('./db');
    const logo = getActiveLogoPath() || '/logo.png';
    const host = getPublicOrigin(req);
    // El botón lleva al grupo que el admin puso en Configuración (link del grupo de WhatsApp),
    // con respaldo en el enlace actual de Bingo JY para no romper anuncios activos.
    const filaLink = db.prepare("SELECT value FROM settings WHERE key = 'whatsapp_link'").get();
    const linkConfig = ((filaLink && filaLink.value) || '').trim();
    const FALLBACK_LINK_JY = 'https://chat.whatsapp.com/Cabm1fPwMQmE6dLoOQpLWq?s=cl&p=a&mlu=4&ilr=4';
    const link = /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+/.test(linkConfig) ? linkConfig : FALLBACK_LINK_JY;
    const html = fs.readFileSync(path.join(__dirname, 'paginas/grupo.html'), 'utf8')
      .replace(/__LINK__/g, link.replace(/&/g, '&amp;').replace(/"/g, ''))
      .replace(/__NOTA__/g, 'Se abre WhatsApp y entras directo al grupo')
      .replace(/__LOGO_ABS__/g, escapeHtmlAttr(logo.startsWith('http') ? logo : host + logo))
      .replace(/__LOGO__/g, escapeHtmlAttr(logo))
      .replace(/__URL__/g, escapeHtmlAttr(host + '/grupo'));
    res.set('Cache-Control', 'no-cache').type('html').send(html);
  } catch (e) {
    res.status(500).send('No se pudo cargar la página');
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/sorteos', sorteosRoutes);
app.use('/api/cartones', cartonesRoutes);
app.use('/api/ventas', ventasRoutes);
app.use('/api/jugadores', jugadoresRoutes);
app.use('/api/historial', require('./routes/historial'));
app.use('/api/patrones-personalizados', patronesPersonalizadosRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/logs', logsRoutes);
app.use('/api/push', pushRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Un error dentro de cualquier ruta (ej. un fallo de la base de datos) responde con el mensaje real en JSON en vez de la página genérica
// «Internal Server Error», y queda anotado en el log del servidor: así se ve de inmediato qué falló.
app.use('/api', (err, req, res, next) => {
  console.error('[server] error en', req.method, req.originalUrl, '->', err && err.stack ? err.stack : err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Error del servidor: ' + ((err && err.message) || 'desconocido') });
});

// Red de seguridad: un error sin capturar en CUALQUIER handler (ej. un
// endpoint async que rechaza una promesa) por defecto tumba TODO el proceso
// en Node, cortando a TODOS los usuarios conectados por un solo pedido malo
// (visto en producción: un bot pegándole a /api/auth/login sin body dejó el
// server en loop de reinicios). Loguear y seguir vivo es mucho mejor que eso.
process.on('unhandledRejection', (err) => {
  console.error('[server] unhandledRejection:', err);
});
process.on('uncaughtException', (err) => {
  console.error('[server] uncaughtException:', err);
});

attachSockets(io);
try { require('./historial').sincronizarHistorial(); } catch (e) { console.error('[historial] sincronización inicial:', e.message); } // guarda los sorteos ya finalizados
require('./limpiarComprobantes').iniciarLimpiezaComprobantes(); // los comprobantes se guardan solo 24 h tras resolverse
iniciarLiberadorPendientes(io);
iniciarRecordatorioPago();

// El bot de WhatsApp es un canal adicional (ver whatsappBot.js) -- si falla
// al conectar (sin internet, credenciales corruptas, etc.) el resto de la
// app tiene que seguir funcionando exactamente igual, por eso no se espera
// (sin await) y cualquier error queda solo logueado acá.
initWhatsappBot(io).catch((err) => {
  console.error('[server] No se pudo iniciar el bot de WhatsApp (la app sigue funcionando igual):', err.message);
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`Bingo backend escuchando en http://localhost:${PORT}`);
});
