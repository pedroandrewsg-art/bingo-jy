// sorteadorAuto.js — Sorteador automático: saca bolillas solo, a un ritmo aleatorio
// configurable (Configuración → Sorteador, ver routes/settings.js), sin que el admin
// tenga que tocar nada. El rango aleatorio es a propósito: un intervalo exacto y
// repetido entre mensajes del bot de WhatsApp (ver whatsappBot.js) se ve como spam
// automatizado y arriesga el número; variar el tiempo lo hace ver más humano. El ritmo
// es una sola configuración global (no por sorteo): se define una vez y vale para
// cualquier sorteo que uses el sorteador.
//
// Solo puede haber un sorteo 'en_juego' a la vez en todo el sistema (invariante ya
// usado en routes/sorteos.js), así que el timer vivo es un singleton en memoria. Si el
// proceso se reinicia, ese timer se pierde -- la migración en db.js fuerza cualquier
// 'corriendo' guardado a 'pausado' al arrancar, para no mentir sobre si sigue corriendo.
const db = require('./db');

const RITMO_MIN_DEFAULT = 2;
const RITMO_MAX_DEFAULT = 4;

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

function obtenerRitmo() {
  const min = Number(getSetting('sorteador_ritmo_min'));
  const max = Number(getSetting('sorteador_ritmo_max'));
  return {
    min: Number.isFinite(min) && min > 0 ? min : RITMO_MIN_DEFAULT,
    max: Number.isFinite(max) && max > 0 ? max : RITMO_MAX_DEFAULT,
  };
}

let timeoutActivo = null; // { sorteoId, handle }

// Con el bot de WhatsApp en modo 'leer' los números los canta la admin en el grupo y el bot los toma de ahí;
// si además corriera el sorteador habría dos fuentes de bolillas mezcladas (y las del sorteador ni siquiera
// salen en el grupo, porque en modo 'leer' el bot no publica). Por eso no se deja arrancar ni reanudar.
const MSG_BOT_LEER = 'El bot de WhatsApp está en modo "leer" (los números los toma de lo que escribes en el grupo). Para usar el sorteador automático, cambia el bot a modo "publicar" en Configuración → Bot de WhatsApp.';
function botEnModoLeer() {
  return getSetting('whatsapp_bot_modo') === 'leer';
}

function limpiarTimeout() {
  if (timeoutActivo) {
    clearTimeout(timeoutActivo.handle);
    timeoutActivo = null;
  }
}

function randomMs(minSeg, maxSeg) {
  const min = Math.max(1, Number(minSeg) || 1);
  const max = Math.max(min, Number(maxSeg) || min);
  const seg = min + Math.random() * (max - min);
  return Math.round(seg * 1000);
}

function programarSiguiente(sorteoId, io) {
  limpiarTimeout();
  const { min, max } = obtenerRitmo();
  const handle = setTimeout(() => cantarBolaAuto(sorteoId, io), randomMs(min, max));
  timeoutActivo = { sorteoId, handle };
}

// Saca UNA bolilla al azar entre las que todavía no salieron (1-75) y la canta igual
// que si el admin la hubiera tocado a mano: misma actualización de numeros_extraidos,
// mismo marcado automático de cartones (que puede generar un reclamo y, con él, una
// pausa automática -- ver pausarPorReclamo más abajo, llamada desde evaluarReclamos
// en routes/cartones.js), mismo aviso al grupo de WhatsApp.
function cantarBolaAuto(sorteoId, io) {
  const sorteo = db
    .prepare('SELECT numeros_extraidos, estatus, sorteador_auto_estado FROM sorteos WHERE id = ?')
    .get(sorteoId);
  // Puede haber cambiado desde que se programó este timeout (el admin lo pausó o
  // detuvo, el sorteo se finalizó...) -- nunca asumir que sigue igual.
  if (!sorteo || sorteo.estatus !== 'en_juego' || sorteo.sorteador_auto_estado !== 'corriendo') {
    timeoutActivo = null;
    return;
  }

  const lista = JSON.parse(sorteo.numeros_extraidos || '[]');
  const disponibles = [];
  for (let n = 1; n <= 75; n++) if (!lista.includes(n)) disponibles.push(n);
  if (!disponibles.length) {
    // Las 75 bolillas ya salieron: no queda nada más que cantar.
    db.prepare("UPDATE sorteos SET sorteador_auto_estado = 'apagado' WHERE id = ?").run(sorteoId);
    timeoutActivo = null;
    io.to(`sorteo-${sorteoId}`).emit('sorteador-auto-estado', { sorteoId: Number(sorteoId), estado: 'apagado', motivo: 'agotado' });
    return;
  }

  const numero = disponibles[Math.floor(Math.random() * disponibles.length)];
  lista.push(numero);
  db.prepare('UPDATE sorteos SET numeros_extraidos = ?, bola_actual = ? WHERE id = ?').run(JSON.stringify(lista), numero, sorteoId);

  io.to(`sorteo-${sorteoId}`).emit('numeros-cantados', { sorteoId: Number(sorteoId), numerosExtraidos: lista });
  try {
    require('./whatsappBot').publicarNumeroCantado(numero, { deshecho: false });
  } catch (e) {
    console.error('[sorteadorAuto] no se pudo publicar en WhatsApp:', e.message);
  }
  const { marcarNumeroAutomatico } = require('./routes/cartones');
  marcarNumeroAutomatico(sorteoId, numero, io);

  // Si marcarNumeroAutomatico disparó un reclamo, pausarPorReclamo ya dejó el
  // sorteo en 'pausado' -- en ese caso NO se programa la siguiente bolilla.
  const actual = db.prepare('SELECT sorteador_auto_estado FROM sorteos WHERE id = ?').get(sorteoId);
  if (actual && actual.sorteador_auto_estado === 'corriendo') {
    programarSiguiente(sorteoId, io);
  } else {
    timeoutActivo = null;
  }
}

function iniciar(sorteoId, io) {
  const sorteo = db.prepare('SELECT estatus, cantador_activo FROM sorteos WHERE id = ?').get(sorteoId);
  if (!sorteo) return { error: 'Sorteo no encontrado' };
  if (sorteo.estatus !== 'en_juego') return { error: 'Iniciá el juego antes de prender el sorteador automático.' };
  if (!sorteo.cantador_activo) return { error: 'Activá primero el cantador de números para este sorteo.' };
  if (botEnModoLeer()) return { error: MSG_BOT_LEER };
  limpiarTimeout();
  db.prepare("UPDATE sorteos SET sorteador_auto_estado = 'corriendo' WHERE id = ?").run(sorteoId);
  io.to(`sorteo-${sorteoId}`).emit('sorteador-auto-estado', { sorteoId: Number(sorteoId), estado: 'corriendo' });
  programarSiguiente(sorteoId, io);
  return { ok: true };
}

function pausar(sorteoId, io, motivo) {
  const sorteo = db.prepare('SELECT sorteador_auto_estado FROM sorteos WHERE id = ?').get(sorteoId);
  if (!sorteo || sorteo.sorteador_auto_estado !== 'corriendo') return { ok: true };
  limpiarTimeout();
  db.prepare("UPDATE sorteos SET sorteador_auto_estado = 'pausado' WHERE id = ?").run(sorteoId);
  io.to(`sorteo-${sorteoId}`).emit('sorteador-auto-estado', { sorteoId: Number(sorteoId), estado: 'pausado', motivo: motivo || 'manual' });
  return { ok: true };
}

function reanudar(sorteoId, io) {
  const sorteo = db.prepare('SELECT estatus, sorteador_auto_estado FROM sorteos WHERE id = ?').get(sorteoId);
  if (!sorteo) return { error: 'Sorteo no encontrado' };
  if (sorteo.estatus !== 'en_juego') return { error: 'El sorteo ya no está en juego.' };
  if (sorteo.sorteador_auto_estado !== 'pausado') return { error: 'El sorteador no está pausado.' };
  if (botEnModoLeer()) return { error: MSG_BOT_LEER };
  db.prepare("UPDATE sorteos SET sorteador_auto_estado = 'corriendo' WHERE id = ?").run(sorteoId);
  io.to(`sorteo-${sorteoId}`).emit('sorteador-auto-estado', { sorteoId: Number(sorteoId), estado: 'corriendo' });
  programarSiguiente(sorteoId, io);
  return { ok: true };
}

function detener(sorteoId, io) {
  limpiarTimeout();
  const info = db.prepare("UPDATE sorteos SET sorteador_auto_estado = 'apagado' WHERE id = ?").run(sorteoId);
  if (!info.changes) return { error: 'Sorteo no encontrado' };
  io.to(`sorteo-${sorteoId}`).emit('sorteador-auto-estado', { sorteoId: Number(sorteoId), estado: 'apagado' });
  return { ok: true };
}

// Llamado desde evaluarReclamos (routes/cartones.js) apenas se crea un reclamo
// pendiente: si el sorteador automático de ese sorteo está corriendo, se pausa solo.
// El admin decide a mano cuándo reanudarlo (nunca automático), para tener tiempo de
// validar el reclamo con calma -- aunque lleguen dos reclamos casi juntos.
function pausarPorReclamo(sorteoId, io) {
  pausar(sorteoId, io, 'reclamo');
}

module.exports = { iniciar, pausar, reanudar, detener, pausarPorReclamo, obtenerRitmo };
