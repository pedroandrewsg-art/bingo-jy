// whatsappBot.js — Bingo J&V: bot de WhatsApp igual al de Bingo Prime (ver whatsappBotReal.js).
// Este archivo es un envoltorio a propósito: si el bot no se puede cargar (por ejemplo, falta instalar sus
// dependencias o la versión de Node del servidor no las soporta), el resto del sistema arranca igual y el
// bot queda apagado, en vez de tumbar toda la página. Todo lo que importa este módulo sigue funcionando.
let real = null;
try {
  real = require('./whatsappBotReal');
} catch (e) {
  console.error('[whatsappBot] no se pudo cargar el bot (el resto del sistema sigue igual):', e && e.message);
}

const SIN_BOT = 'El bot de WhatsApp no está disponible en este servidor';
const apagado = {
  async initWhatsappBot() {},
  getEstado() {
    return {
      conectado: false, conectando: false, qrDataUrl: null, numero: null, grupos: [], grupoSeleccionado: '',
      modo: 'publicar',
    };
  },
  async desconectar() {},
  publicarNumeroCantado() {},
  async enviarPrueba() { throw new Error(SIN_BOT); },
};

module.exports = real || apagado;
