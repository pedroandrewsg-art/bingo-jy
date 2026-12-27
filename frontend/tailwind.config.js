// Paleta y fuentes compiladas a tailwind.css con `node build.js` para que el
// celular no tenga que ejecutar Tailwind CDN en el navegador.
// Marca Bingo JY: naranja y ámbar cálido sobre fondo noche profundo.
module.exports = Object.assign({ content: ['./app.jsx', './index.html'] }, {
  theme: {
    extend: {
      colors: {
        bingonight: '#2a0e02',
        bingoindigo: '#7c2d12',
        bingopurple: '#ea580c',   // naranja principal
        bingoviolet: '#fb923c',   // naranja claro
        bingoaccent: '#fdba74',   // ámbar luminoso (acentos y degradés)
        crema: '#fff7ed',
        // Se redefinen las paletas base para que todo el sistema (panel admin,
        // consulta, sala de juego y modales) mantenga la marca naranja de Bingo JY.
        slate: {
          50: '#fffaf5',
          100: '#fff3e6',
          200: '#fed7aa',
          300: '#fdba74',
          400: '#d6a47c',
          500: '#b37a52',
          600: '#855233',
          700: '#5e341c',
          800: '#3d1c0b',
          900: '#271005',
          950: '#190902',
        },
        violet: {
          50: '#fff7ed',
          100: '#ffedd5',
          200: '#fed7aa',
          300: '#fdba74',
          400: '#fb923c',
          500: '#f97316',
          600: '#ea580c',
          700: '#c2410c',
          800: '#9a3412',
          900: '#7c2d12',
        },
        purple: {
          400: '#fb923c',
          500: '#f97316',
          600: '#ea580c',
          700: '#c2410c',
        },
        fuchsia: {
          300: '#fdba74',
          400: '#fb923c',
          500: '#f97316',
          700: '#c2410c',
        },
      },
      boxShadow: {
        glow: '0 0 28px rgba(249,115,22,0.42)',
        boton: '0 6px 0 #9a3412, 0 10px 18px rgba(0,0,0,0.45)',
      },
      fontFamily: {
        carton: ['Rajdhani', 'sans-serif'],
        titulo: ['Rajdhani', 'sans-serif'],
        marca: ['Cinzel', 'Rajdhani', 'serif'],
      },
    },
  },
});
