// app.js — Frontend del Sistema de Bingo Virtual Automatizado (React sin build, vía CDN + Babel standalone)
const { useState, useEffect, useContext, createContext, useMemo, useRef } = React;

const API_BASE = window.BINGO_API_BASE || 'http://localhost:4000/api';
const SOCKET_BASE = API_BASE.replace(/\/api\/?$/, '');
const socket = io(SOCKET_BASE, { autoConnect: true, transports: ['websocket', 'polling'] });
// Salas de sorteo a las que esta pestaña pidió entrar. Si la conexión se corta y vuelve (muy común en celulares: cambio de red,
// pantalla bloqueada, app en segundo plano) el servidor ya no tiene al jugador en la sala y deja de mandarle los números
// cantados hasta que recargue la página; por eso se vuelve a entrar sola en cada (re)conexión.
// Varias pantallas de la misma pestaña pueden pedir la MISMA sala a la vez (la sala de juego y la tienda de cartones del mismo
// sorteo, o la consulta pública). Cada una hace su propio join y, al desmontarse, su leave: si el primer leave sacaba al socket de
// la sala, el jugador dejaba de recibir los números cantados y las marcas hasta recargar la página. Por eso se cuentan los usos y
// solo se sale de la sala cuando ya nadie la necesita.
const salasUnidas = new Map(); // sorteoId -> cuántas pantallas la están usando
const emitirSocket = socket.emit.bind(socket);
socket.emit = (evento, ...args) => {
  if (evento === 'join-sorteo' && args[0]) salasUnidas.set(args[0].sorteoId, (salasUnidas.get(args[0].sorteoId) || 0) + 1);
  if (evento === 'leave-sorteo' && args[0]) {
    const quedan = (salasUnidas.get(args[0].sorteoId) || 1) - 1;
    if (quedan > 0) { salasUnidas.set(args[0].sorteoId, quedan); return socket; } // otra pantalla sigue usando esta sala
    salasUnidas.delete(args[0].sorteoId);
  }
  return emitirSocket(evento, ...args);
};
socket.on('connect', () => { salasUnidas.forEach((usos, sorteoId) => emitirSocket('join-sorteo', { sorteoId })); });

// Colores de cartones que se pueden elegir al crear un sorteo (cada color tiene sus propios cartones, sin repetir).
const COLORS = ['Verde', 'Morado', 'Amarillo', 'Azul', 'Rojo', 'Naranja', 'Negro', 'Rosa', 'Fucsia', 'Turquesa', 'Celeste', 'Índigo', 'Dorado', 'Plateado', 'Blanco', 'Vino', 'Lima', 'Menta', 'Marrón', 'Gris'];
const COMBOS = [1, 2, 3, 4];

// Espejo de DEPENDENCIAS_FIGURAS en backend/routes/sorteos.js: "Picado" solo
// se puede elegir si también se elige su figura base (Cartón Lleno) -- se
// valida acá además de en el servidor para dar el error al instante, antes
// de mandar el form.
const DEPENDENCIAS_FIGURAS = { carton_lleno_picado: 'carton_lleno' };

// Estilo decorativo de cartón según el color asignado al sorteo/lote — NO
// es el tema visual (ver CARD_THEMES): esto solo define la "bolita" de los
// números marcados (style.mark) y, en modo "Sin tema", también el borde y
// la barra de encabezado del cartón (style.border/style.header).
// `markText` = color de texto legible sobre el degradado `mark` — la mayoría
// son oscuros y usan texto blanco, pero los colores claros (Blanco, Plateado,
// Dorado, Lima, Menta, Amarillo) necesitan texto oscuro o quedan casi
// invisibles (ej. "Carta 1" en blanco sobre un cartón Blanco).
const CARD_COLOR_STYLES = {
  Verde: { border: 'border-emerald-500/60', header: 'bg-emerald-500/20 text-emerald-300', mark: 'from-emerald-500 to-emerald-700', markText: 'text-white' },
  Morado: { border: 'border-violet-500/60', header: 'bg-violet-500/20 text-violet-300', mark: 'from-violet-500 to-purple-700', markText: 'text-white' },
  Amarillo: { border: 'border-amber-500/60', header: 'bg-amber-500/20 text-amber-300', mark: 'from-amber-400 to-amber-600', markText: 'text-slate-900' },
  Azul: { border: 'border-indigo-400/60', header: 'bg-indigo-400/20 text-indigo-300', mark: 'from-indigo-400 to-violet-700', markText: 'text-white' },
  Rojo: { border: 'border-red-500/60', header: 'bg-red-500/20 text-red-300', mark: 'from-red-500 to-red-700', markText: 'text-white' },
  Naranja: { border: 'border-orange-500/60', header: 'bg-orange-500/20 text-orange-300', mark: 'from-orange-400 to-orange-600', markText: 'text-slate-900' },
  Negro: { border: 'border-slate-500/60', header: 'bg-slate-700/40 text-slate-200', mark: 'from-slate-700 to-slate-900', markText: 'text-white' },
  Rosa: { border: 'border-pink-400/60', header: 'bg-pink-400/20 text-pink-300', mark: 'from-pink-400 to-pink-600', markText: 'text-white' },
  Fucsia: { border: 'border-fuchsia-500/60', header: 'bg-fuchsia-500/20 text-fuchsia-300', mark: 'from-fuchsia-500 to-fuchsia-700', markText: 'text-white' },
  Turquesa: { border: 'border-teal-400/60', header: 'bg-teal-400/20 text-teal-300', mark: 'from-teal-400 to-teal-600', markText: 'text-slate-900' },
  Celeste: { border: 'border-sky-400/60', header: 'bg-sky-400/20 text-sky-300', mark: 'from-sky-400 to-sky-600', markText: 'text-slate-900' },
  Índigo: { border: 'border-indigo-600/60', header: 'bg-indigo-600/20 text-indigo-300', mark: 'from-indigo-600 to-indigo-900', markText: 'text-white' },
  Dorado: { border: 'border-yellow-500/60', header: 'bg-yellow-500/20 text-yellow-300', mark: 'from-yellow-400 to-yellow-600', markText: 'text-slate-900' },
  Plateado: { border: 'border-slate-300/60', header: 'bg-slate-300/20 text-slate-200', mark: 'from-slate-300 to-slate-500', markText: 'text-slate-900' },
  Blanco: { border: 'border-slate-200/60', header: 'bg-slate-100/20 text-slate-100', mark: 'from-slate-100 to-slate-300', markText: 'text-slate-900' },
  Vino: { border: 'border-rose-800/60', header: 'bg-rose-800/20 text-rose-300', mark: 'from-rose-800 to-rose-950', markText: 'text-white' },
  Lima: { border: 'border-lime-400/60', header: 'bg-lime-400/20 text-lime-300', mark: 'from-lime-400 to-lime-600', markText: 'text-slate-900' },
  Menta: { border: 'border-green-300/60', header: 'bg-green-300/20 text-green-200', mark: 'from-green-300 to-green-500', markText: 'text-slate-900' },
  Marrón: { border: 'border-amber-800/60', header: 'bg-amber-800/20 text-amber-300', mark: 'from-amber-800 to-amber-950', markText: 'text-white' },
  Gris: { border: 'border-gray-400/60', header: 'bg-gray-400/20 text-gray-300', mark: 'from-gray-400 to-gray-600', markText: 'text-slate-900' },
};
const DEFAULT_CARD_STYLE = { border: 'border-bingopurple/30', header: 'bg-slate-900 text-violet-300', mark: 'from-bingopurple to-bingoaccent', markText: 'text-white' };

// Temas visuales del cartón — SOLO decorativos (encabezado B-I-N-G-O + ícono
// de la casilla LIBRE), independientes de `color` (que es dato de negocio:
// precio/catálogo del sorteo). El admin elige uno en Configuración (ver
// TemaCartonPicker) y aplica a TODOS los cartones de la app por igual — la
// bolita de un número marcado sigue usando el color del sorteo (CARD_COLOR_STYLES),
// no el tema, para no perder esa información de un vistazo.
// Temas visuales del cartón — SOLO decorativos (encabezado B-I-N-G-O, casilla
// LIBRE, fondo/borde del cartón), independientes de `color` (dato de negocio:
// precio/catálogo del sorteo). El admin elige uno en Configuración (ver
// TemaCartonPicker) y aplica a TODOS los cartones de la app por igual — la
// "bolita" de un número marcado SIEMPRE usa el color del sorteo
// (CARD_COLOR_STYLES/style.mark), nunca el tema, para no perder esa
// información de un vistazo. Todos los temas (menos "ninguno") usan colores
// hex directos vía `style` inline en MiniCard, NO clases Tailwind — así un
// mismo cartón puede pintarse con cualquiera de los 62 temas importados del
// generador de cartones (PDF) sin tener que escribir clases a mano para cada
// uno (ver CARD_THEMES_GENERADOR más abajo).
const CARD_THEMES = {
  ninguno: {
    // "Sin tema" — el look clásico de antes de tener temas: header sin
    // colores (solo texto), LIBRE en vez de ícono, marcas cuadradas en vez
    // de "bolita", fondo/borde del cartón atados al color del sorteo (no a
    // un tema). `plano: true` es el flag que MiniCard usa para saltarse
    // TODO el resto de los campos de abajo (headerColores, cartonFondo...).
    nombre: 'Sin tema (clásico)',
    plano: true,
  },
  'flores-amarillas': {
    // Tema del 21 de septiembre (Día de la Primavera): fondo ilustrado de
    // girasoles (cartonImagen), encabezado que alterna pétalo amarillo y
    // hoja verde, casillas crema translúcidas y un girasol en el centro.
    nombre: 'Flores Amarillas',
    headerColores: ['#facc15', '#65a30d', '#facc15', '#65a30d', '#facc15'],
    headerTexto: ['#14532d', '#ffffff', '#14532d', '#ffffff', '#14532d'],
    numeroFondo: 'rgba(255, 251, 235, 0.9)',
    numeroTexto: '#14532d',
    cartonFondo: ['#14532d', '#3f6212', '#a16207'],
    cartonImagen: girasolesFondoUri(),
    bordeColor: '#fde047',
    libre: '🌻',
  },
  arcoiris: {
    nombre: 'Arcoíris Clásico',
    headerColores: ['#e11d48', '#f97316', '#f59e0b', '#059669', '#2563eb'],
    headerTexto: '#ffffff',
    numeroFondo: '#0f172a',
    numeroTexto: '#cbd5e1',
    cartonFondo: ['#2e1065', '#1e293b', '#4c0519'],
    bordeColor: '#f0abfc',
    libre: '★',
  },
  neon: {
    nombre: 'Neón Nocturno',
    headerColores: ['#0f0620', '#0f0620', '#0f0620', '#0f0620', '#0f0620'],
    headerTexto: ['#e879f9', '#22d3ee', '#a3e635', '#fbbf24', '#a78bfa'],
    glow: true, // agrega brillo de neón (text-shadow) al texto del header
    numeroFondo: '#0f172a',
    numeroTexto: '#e2e8f0',
    cartonFondo: ['#020617', '#4a044e', '#083344'],
    bordeColor: '#e879f9',
    libre: '✦',
  },
  dorado: {
    nombre: 'Dorado Elegante',
    headerColores: ['#fcd34d', '#fde047', '#f59e0b', '#eab308', '#fbbf24'],
    headerTexto: '#451a03',
    numeroFondo: '#fffbeb',
    numeroTexto: '#78350f',
    cartonFondo: ['#451a03', '#1c1917'],
    bordeColor: '#fcd34d',
    libre: '👑',
  },
  tropical: {
    nombre: 'Tropical',
    headerColores: ['#2dd4bf', '#10b981', '#a3e635', '#eab308', '#fb923c'],
    headerTexto: ['#ffffff', '#ffffff', '#052e16', '#422006', '#ffffff'],
    numeroFondo: '#f0fdfa',
    numeroTexto: '#134e4a',
    cartonFondo: ['#134e4a', '#166534'],
    bordeColor: '#5eead4',
    libre: '🌴',
  },
  fiesta: {
    nombre: 'Fiesta',
    headerColores: ['#ec4899', '#a855f7', '#eab308', '#3b82f6', '#22c55e'],
    headerTexto: ['#ffffff', '#ffffff', '#422006', '#ffffff', '#ffffff'],
    numeroFondo: '#fdf4ff',
    numeroTexto: '#581c87',
    cartonFondo: ['#701a75', '#1e293b'],
    bordeColor: '#f0abfc',
    libre: '🎉',
  },
  pastel: {
    nombre: 'Pastel Soñado',
    headerColores: ['#fbcfe8', '#ddd6fe', '#a7f3d0', '#fed7aa', '#bae6fd'],
    headerTexto: '#3f3f46',
    numeroFondo: '#fdf2f8',
    numeroTexto: '#831843',
    cartonFondo: ['#500724', '#312e81'],
    bordeColor: '#f9a8d4',
    libre: '🦋',
  },
  real: {
    nombre: 'Realeza',
    headerColores: ['#6d28d9', '#fbbf24', '#6d28d9', '#fbbf24', '#6d28d9'],
    headerTexto: ['#ffffff', '#422006', '#ffffff', '#422006', '#ffffff'],
    numeroFondo: '#faf5ff',
    numeroTexto: '#4c1d95',
    cartonFondo: ['#3b0764', '#1e1b4b'],
    bordeColor: '#fbbf24',
    libre: '👑',
  },
  deportivo: {
    nombre: 'Deportivo',
    headerColores: ['#16a34a', '#f8fafc', '#0f172a', '#dc2626', '#2563eb'],
    headerTexto: ['#ffffff', '#0f172a', '#ffffff', '#ffffff', '#ffffff'],
    numeroFondo: '#f8fafc',
    numeroTexto: '#0f172a',
    cartonFondo: ['#052e16', '#0f172a'],
    bordeColor: '#22c55e',
    libre: '⚽',
  },
  navideno: {
    nombre: 'Navideño',
    headerColores: ['#dc2626', '#16a34a', '#fbbf24', '#16a34a', '#dc2626'],
    headerTexto: '#ffffff',
    numeroFondo: '#fef2f2',
    numeroTexto: '#7f1d1d',
    cartonFondo: ['#7f1d1d', '#14532d'],
    bordeColor: '#fbbf24',
    libre: '🎄',
  },
  halloween: {
    nombre: 'Halloween',
    headerColores: ['#f97316', '#581c87', '#0f0620', '#581c87', '#f97316'],
    headerTexto: ['#ffffff', '#ffffff', '#fb923c', '#ffffff', '#ffffff'],
    numeroFondo: '#1c1917',
    numeroTexto: '#fed7aa',
    cartonFondo: ['#1c1917', '#3b0764'],
    bordeColor: '#f97316',
    libre: '🎃',
  },
};

// Temas importados 1:1 desde el "Generador de Cartones Bingo" (temasPredefinidos.js,
// backend/render/temasPredefinidos.js) — mismos colores exactos que usa el PDF, para
// que el cartón interactivo se vea igual que el cartón impreso de ese tema. A diferencia
// de los 10 temas base de arriba (definidos con clases Tailwind), estos usan colores hex
// directos vía `style` inline (ver MiniCard) porque son datos, no clases pensadas de antemano.
const CARD_THEMES_GENERADOR = {
  "gen-neon-nocturno": {
    nombre: "Neón Nocturno",
    headerColores: ["#f472b6","#c084fc","#818cf8","#38bdf8","#34d399"],
    headerTexto: "#0b0f2a",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#7c3aed","#0ea5e9"],
    bordeColor: "#f0abfc",
    libre: "✨",
  },
  "gen-carnaval": {
    nombre: "Carnaval",
    headerColores: ["#dc2626","#f97316","#facc15","#16a34a","#2563eb"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#facc15",
    libre: "🎊",
  },
  "gen-elegante-oro": {
    nombre: "Elegante Oro",
    headerColores: ["#d4af37","#e5c76b","#d4af37","#e5c76b","#d4af37"],
    headerTexto: "#1c1917",
    numeroFondo: "#f5f1e6",
    numeroTexto: "#1c1917",
    cartonFondo: ["#1c1917","#292524"],
    bordeColor: "#d4af37",
    libre: "♛",
  },
  "gen-pastel-fiesta": {
    nombre: "Pastel Fiesta",
    headerColores: ["#f9a8d4","#c4b5fd","#93c5fd","#6ee7b7","#fde68a"],
    headerTexto: "#3f3f46",
    numeroFondo: "#fafafa",
    numeroTexto: "#3f3f46",
    cartonFondo: ["#ffffff"],
    bordeColor: "#f9a8d4",
    libre: "🎈",
  },
  "gen-navidad-clasica": {
    nombre: "Navidad Clásica",
    headerColores: ["#dc2626","#16a34a","#dc2626","#16a34a","#dc2626"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#dc2626",
    libre: "🎄",
  },
  "gen-halloween": {
    nombre: "Halloween Terrorífico",
    headerColores: ["#f97316","#000000","#f97316","#000000","#f97316"],
    headerTexto: "#ffffff",
    numeroFondo: "#fef3c7",
    numeroTexto: "#1c1917",
    cartonFondo: ["#1c1917","#292524"],
    bordeColor: "#f97316",
    libre: "🎃",
  },
  "gen-ano-nuevo": {
    nombre: "Año Nuevo Dorado",
    headerColores: ["#d4af37","#f0d878","#d4af37","#f0d878","#d4af37"],
    headerTexto: "#1a1a2e",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#d4af37",
    libre: "🎆",
  },
  "gen-san-valentin": {
    nombre: "San Valentín",
    headerColores: ["#ec4899","#f472b6","#ec4899","#f472b6","#ec4899"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#ec4899",
    libre: "💕",
  },
  "gen-pascua": {
    nombre: "Pascua Primaveral",
    headerColores: ["#fca5a5","#fde68a","#bef264","#93c5fd","#c4b5fd"],
    headerTexto: "#3f3f46",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#a78bfa",
    libre: "🐰",
  },
  "gen-dia-madre": {
    nombre: "Día de la Madre",
    headerColores: ["#f472b6","#f9a8d4","#f472b6","#f9a8d4","#f472b6"],
    headerTexto: "#831843",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#f472b6",
    libre: "💐",
  },
  "gen-dia-padre": {
    nombre: "Día del Padre",
    headerColores: ["#1e40af","#2563eb","#1e40af","#2563eb","#1e40af"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#3b82f6",
    libre: "🎉",
  },
  "gen-patriotico": {
    nombre: "Fiesta Patriótica",
    headerColores: ["#dc2626","#2563eb","#dc2626","#2563eb","#dc2626"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#dc2626",
    libre: "🎉",
  },
  "gen-verano": {
    nombre: "Verano Playero",
    headerColores: ["#0ea5e9","#38bdf8","#0ea5e9","#38bdf8","#0ea5e9"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#facc15",
    libre: "🏖️",
  },
  "gen-otono": {
    nombre: "Otoño Dorado",
    headerColores: ["#ea580c","#d97706","#ea580c","#d97706","#ea580c"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#fffbeb"],
    bordeColor: "#ea580c",
    libre: "🍂",
  },
  "gen-invierno": {
    nombre: "Invierno Nevado",
    headerColores: ["#0284c7","#38bdf8","#0284c7","#38bdf8","#0284c7"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#7dd3fc",
    libre: "⛄",
  },
  "gen-primavera": {
    nombre: "Primavera Floral",
    headerColores: ["#f9a8d4","#bef264","#fde68a","#93c5fd","#c4b5fd"],
    headerTexto: "#3f3f46",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#84cc16",
    libre: "🌸",
  },
  "gen-espacio": {
    nombre: "Espacio Galáctico",
    headerColores: ["#7c3aed","#a78bfa","#7c3aed","#a78bfa","#7c3aed"],
    headerTexto: "#ffffff",
    numeroFondo: "#e0e7ff",
    numeroTexto: "#1e1b4b",
    cartonFondo: ["#1e1b4b","#312e81"],
    bordeColor: "#a78bfa",
    libre: "🚀",
  },
  "gen-dinosaurios": {
    nombre: "Dinosaurios Jurásicos",
    headerColores: ["#65a30d","#84cc16","#65a30d","#84cc16","#65a30d"],
    headerTexto: "#052e16",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#f0fdf4"],
    bordeColor: "#65a30d",
    libre: "🦖",
  },
  "gen-safari": {
    nombre: "Safari Aventura",
    headerColores: ["#b45309","#d97706","#b45309","#d97706","#b45309"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#fef3c7"],
    bordeColor: "#b45309",
    libre: "🦁",
  },
  "gen-piratas": {
    nombre: "Piratas del Caribe",
    headerColores: ["#78350f","#a16207","#78350f","#a16207","#78350f"],
    headerTexto: "#ffffff",
    numeroFondo: "#f5f1e6",
    numeroTexto: "#1c1917",
    cartonFondo: ["#f5f1e6"],
    bordeColor: "#a16207",
    libre: "🏴‍☠️",
  },
  "gen-unicornios": {
    nombre: "Unicornios Mágicos",
    headerColores: ["#f9a8d4","#d8b4fe","#93c5fd","#a7f3d0","#fde68a"],
    headerTexto: "#581c87",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#d8b4fe",
    libre: "🦄",
  },
  "gen-circo": {
    nombre: "Circo Divertido",
    headerColores: ["#dc2626","#ef4444","#dc2626","#ef4444","#dc2626"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#facc15",
    libre: "🎪",
  },
  "gen-superheroes": {
    nombre: "Superhéroes en Acción",
    headerColores: ["#dc2626","#2563eb","#dc2626","#2563eb","#dc2626"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#dc2626",
    libre: "🦸",
  },
  "gen-arcade": {
    nombre: "Retro Arcade",
    headerColores: ["#22d3ee","#f472b6","#22d3ee","#f472b6","#22d3ee"],
    headerTexto: "#000000",
    numeroFondo: "#e4e4e7",
    numeroTexto: "#18181b",
    cartonFondo: ["#18181b","#27272a"],
    bordeColor: "#22d3ee",
    libre: "👾",
  },
  "gen-futbol": {
    nombre: "Fútbol Campeón",
    headerColores: ["#16a34a","#22c55e","#16a34a","#22c55e","#16a34a"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#16a34a",
    libre: "⚽",
  },
  "gen-payasos": {
    nombre: "Payasos Alegres",
    headerColores: ["#dc2626","#f97316","#facc15","#16a34a","#2563eb"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#facc15",
    libre: "🤡",
  },
  "gen-dulces": {
    nombre: "Dulces y Caramelos",
    headerColores: ["#f9a8d4","#c4b5fd","#93c5fd","#6ee7b7","#fde68a"],
    headerTexto: "#3f3f46",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#f472b6",
    libre: "🍬",
  },
  "gen-robots": {
    nombre: "Robots del Futuro",
    headerColores: ["#334155","#64748b","#334155","#64748b","#334155"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#f1f5f9"],
    bordeColor: "#64748b",
    libre: "🤖",
  },
  "gen-casino": {
    nombre: "Casino Las Vegas",
    headerColores: ["#d4af37","#e5c76b","#d4af37","#e5c76b","#d4af37"],
    headerTexto: "#1c1917",
    numeroFondo: "#f5f1e6",
    numeroTexto: "#1c1917",
    cartonFondo: ["#1c1917","#292524"],
    bordeColor: "#d4af37",
    libre: "🎰",
  },
  "gen-gala-plateada": {
    nombre: "Gala Plateada",
    headerColores: ["#52525b","#a1a1aa","#52525b","#a1a1aa","#52525b"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#a1a1aa",
    libre: "🥂",
  },
  "gen-art-deco": {
    nombre: "Art Déco Dorado",
    headerColores: ["#d4af37","#1c1917","#d4af37","#1c1917","#d4af37"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#fffbeb"],
    bordeColor: "#d4af37",
    libre: "✨",
  },
  "gen-vintage": {
    nombre: "Vintage Sepia",
    headerColores: ["#92400e","#b45309","#92400e","#b45309","#92400e"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#fef3c7"],
    bordeColor: "#92400e",
    libre: "📜",
  },
  "gen-minimalista": {
    nombre: "Minimalista Blanco y Negro",
    headerColores: ["#18181b","#27272a","#18181b","#27272a","#18181b"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#18181b",
    libre: "⚪",
  },
  "gen-champagne": {
    nombre: "Champagne Elegante",
    headerColores: ["#d4af37","#e5c76b","#d4af37","#e5c76b","#d4af37"],
    headerTexto: "#78350f",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#fffbeb"],
    bordeColor: "#d4af37",
    libre: "🥂",
  },
  "gen-esmeralda": {
    nombre: "Esmeralda Real",
    headerColores: ["#059669","#10b981","#059669","#10b981","#059669"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#f0fdf4"],
    bordeColor: "#d4af37",
    libre: "💎",
  },
  "gen-zafiro": {
    nombre: "Zafiro Nocturno",
    headerColores: ["#1d4ed8","#3b82f6","#1d4ed8","#3b82f6","#1d4ed8"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#60a5fa",
    libre: "💠",
  },
  "gen-tropical": {
    nombre: "Paraíso Tropical",
    headerColores: ["#f97316","#eab308","#22c55e","#06b6d4","#ec4899"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#fb923c",
    libre: "🌴",
  },
  "gen-playa": {
    nombre: "Playa Caribeña",
    headerColores: ["#0891b2","#22d3ee","#0891b2","#22d3ee","#0891b2"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#fffbeb"],
    bordeColor: "#f59e0b",
    libre: "🐚",
  },
  "gen-bosque": {
    nombre: "Bosque Encantado",
    headerColores: ["#166534","#16a34a","#166534","#16a34a","#166534"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#f0fdf4"],
    bordeColor: "#84cc16",
    libre: "🍄",
  },
  "gen-jardin": {
    nombre: "Jardín Floral",
    headerColores: ["#f472b6","#d946ef","#a78bfa","#60a5fa","#34d399"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#d946ef",
    libre: "🌷",
  },
  "gen-oceano": {
    nombre: "Océano Profundo",
    headerColores: ["#0e7490","#06b6d4","#0e7490","#06b6d4","#0e7490"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#22d3ee",
    libre: "🐬",
  },
  "gen-desierto": {
    nombre: "Desierto Dorado",
    headerColores: ["#c2410c","#ea580c","#c2410c","#ea580c","#c2410c"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#fef3c7"],
    bordeColor: "#ea580c",
    libre: "🌵",
  },
  "gen-montana": {
    nombre: "Montaña Nevada",
    headerColores: ["#0369a1","#0ea5e9","#0369a1","#0ea5e9","#0369a1"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#0284c7",
    libre: "🏔️",
  },
  "gen-arcoiris": {
    nombre: "Arcoíris Pastel",
    headerColores: ["#f87171","#fb923c","#facc15","#4ade80","#60a5fa"],
    headerTexto: "#3f3f46",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#a78bfa",
    libre: "🌈",
  },
  "gen-atardecer": {
    nombre: "Atardecer Sunset",
    headerColores: ["#f97316","#ec4899","#f97316","#ec4899","#f97316"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#fb923c",
    libre: "🌅",
  },
  "gen-azul-mono": {
    nombre: "Azul Monocromático",
    headerColores: ["#1e40af","#2563eb","#3b82f6","#2563eb","#1e40af"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#3b82f6",
    libre: "💙",
  },
  "gen-rosa-mono": {
    nombre: "Rosa Monocromático",
    headerColores: ["#9d174d","#db2777","#ec4899","#db2777","#9d174d"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#ec4899",
    libre: "💗",
  },
  "gen-blanco-dorado": {
    nombre: "Blanco y Dorado",
    headerColores: ["#d4af37","#e5c76b","#d4af37","#e5c76b","#d4af37"],
    headerTexto: "#78350f",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#d4af37",
    libre: "⭐",
  },
  "gen-lavanda": {
    nombre: "Lavanda Suave",
    headerColores: ["#6d28d9","#8b5cf6","#6d28d9","#8b5cf6","#6d28d9"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#c4b5fd",
    libre: "💜",
  },
  "gen-menta": {
    nombre: "Menta Fresca",
    headerColores: ["#0d9488","#14b8a6","#0d9488","#14b8a6","#0d9488"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#2dd4bf",
    libre: "🌿",
  },
  "gen-fiesta-mexicana": {
    nombre: "Fiesta Mexicana",
    headerColores: ["#16a34a","#fbbf24","#dc2626","#fbbf24","#16a34a"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#f97316",
    libre: "💃",
  },
  "gen-oktoberfest": {
    nombre: "Oktoberfest",
    headerColores: ["#1d4ed8","#facc15","#1d4ed8","#facc15","#1d4ed8"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#fef3c7"],
    bordeColor: "#b45309",
    libre: "🍺",
  },
  "gen-hawaiana": {
    nombre: "Fiesta Hawaiana",
    headerColores: ["#ec4899","#f97316","#22d3ee","#facc15","#22c55e"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#22d3ee",
    libre: "🌺",
  },
  "gen-mardi-gras": {
    nombre: "Mardi Gras",
    headerColores: ["#7c3aed","#16a34a","#d4af37","#16a34a","#7c3aed"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#d4af37",
    libre: "🎭",
  },
  "gen-carnaval-brasil": {
    nombre: "Carnaval Brasileño",
    headerColores: ["#16a34a","#facc15","#2563eb","#facc15","#16a34a"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#2563eb",
    libre: "🥁",
  },
  "gen-cumpleanos": {
    nombre: "Cumpleaños Festivo",
    headerColores: ["#ec4899","#f97316","#facc15","#22c55e","#3b82f6"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#facc15",
    libre: "🎂",
  },
  "gen-baby-shower-celeste": {
    nombre: "Baby Shower Celeste",
    headerColores: ["#93c5fd","#60a5fa","#93c5fd","#60a5fa","#93c5fd"],
    headerTexto: "#1e3a8a",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#60a5fa",
    libre: "👶",
  },
  "gen-baby-shower-rosa": {
    nombre: "Baby Shower Rosa",
    headerColores: ["#f9a8d4","#f472b6","#f9a8d4","#f472b6","#f9a8d4"],
    headerTexto: "#831843",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#f472b6",
    libre: "👶",
  },
  "gen-boda": {
    nombre: "Boda Elegante",
    headerColores: ["#d4af37","#f5d78e","#d4af37","#f5d78e","#d4af37"],
    headerTexto: "#78350f",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#d4af37",
    libre: "💍",
  },
  "gen-regreso-clases": {
    nombre: "Regreso a Clases",
    headerColores: ["#dc2626","#eab308","#2563eb","#16a34a","#f97316"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#eab308",
    libre: "🍎",
  },
  "gen-graduacion": {
    nombre: "Graduación",
    headerColores: ["#1e3a8a","#d4af37","#1e3a8a","#d4af37","#1e3a8a"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#d4af37",
    libre: "🎓",
  },
  "gen-ojo-turco": {
    nombre: "Ojo Turco",
    headerColores: ["#1e3a8a","#0ea5e9","#1e3a8a","#0ea5e9","#1e3a8a"],
    headerTexto: "#ffffff",
    numeroFondo: "#ffffff",
    numeroTexto: "#1a1a2e",
    cartonFondo: ["#ffffff"],
    bordeColor: "#1d4ed8",
    libre: "🧿",
  },
};
const CARD_THEMES_GENERADOR_IDS = Object.keys(CARD_THEMES_GENERADOR);

// Se fusionan en un solo diccionario (mismas claves conviven con las 10 de
// arriba) para que MiniCard/TemaCartonPicker busquen siempre en un solo
// lugar (CARD_THEMES[id]) sin importar de dónde vino el tema.
Object.assign(CARD_THEMES, CARD_THEMES_GENERADOR);
// "ninguno" primero (el "apagado"), después los 10 curados, después los 62
// del generador en el mismo orden/categorías que trae temasPredefinidos.js.
const CARD_THEME_IDS = [
  'ninguno',
  'flores-amarillas',
  'arcoiris', 'neon', 'dorado', 'tropical', 'fiesta', 'pastel', 'real', 'deportivo', 'navideno', 'halloween',
  ...CARD_THEMES_GENERADOR_IDS,
];
const DEFAULT_CARD_THEME = 'arcoiris';

// Fondo ilustrado del tema "Flores Amarillas" (21 de septiembre): un campo de
// girasoles dibujado a mano en SVG, sin imágenes externas. El girasol y la
// hoja se definen UNA sola vez (<defs>) y se reusan con <use>, así el fondo
// pesa pocos KB aunque haya decenas de cartones en pantalla. Se ve en el
// marco y entre las casillas (que son translúcidas, ver numeroFondo).
function girasolesFondoUri() {
  let petalos = '';
  for (let i = 0; i < 18; i++) {
    petalos += '<ellipse cx="0" cy="-66" rx="20" ry="42" transform="rotate(' + (i * 20) + ')" fill="#fde047" stroke="#ca8a04" stroke-width="1.2"/>';
  }
  for (let i = 0; i < 18; i++) {
    petalos += '<ellipse cx="0" cy="-55" rx="17" ry="36" transform="rotate(' + (i * 20 + 10) + ')" fill="#facc15" stroke="#ca8a04" stroke-width="1"/>';
  }
  let semillas = '';
  for (let k = 1; k < 60; k++) {
    const a = k * 2.39996;
    const d = 37 * Math.sqrt(k / 60);
    semillas += '<circle cx="' + (Math.cos(a) * d).toFixed(1) + '" cy="' + (Math.sin(a) * d).toFixed(1) + '" r="2.6" fill="#a16207" opacity="0.9"/>';
  }
  const girasol = (cx, cy, r, rot) => '<use href="#g" transform="translate(' + cx + ' ' + cy + ') rotate(' + rot + ') scale(' + (r / 100) + ')"/>';
  const hoja = (x, y, rot, s) => '<use href="#h" transform="translate(' + x + ' ' + y + ') rotate(' + rot + ') scale(' + s + ')"/>';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 420" preserveAspectRatio="xMidYMid slice">' +
    '<defs>' +
    '<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14532d"/><stop offset="0.55" stop-color="#3f6212"/><stop offset="1" stop-color="#a16207"/></linearGradient>' +
    '<radialGradient id="l" cx="50%" cy="42%" r="65%"><stop offset="0" stop-color="#fde047" stop-opacity="0.34"/><stop offset="1" stop-color="#fde047" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="d"><stop offset="0" stop-color="#92400e"/><stop offset="0.65" stop-color="#451a03"/><stop offset="1" stop-color="#2a1103"/></radialGradient>' +
    '<g id="h"><path d="M0 0 C22 -34 66 -34 90 0 C66 34 22 34 0 0Z" fill="#4d7c0f" stroke="#365314" stroke-width="1.5"/><path d="M6 0 L84 0" stroke="#365314" stroke-width="2"/></g>' +
    '<g id="g">' + petalos + '<circle r="42" fill="url(#d)"/>' + semillas + '</g>' +
    '</defs>' +
    '<rect width="300" height="420" fill="url(#f)"/><rect width="300" height="420" fill="url(#l)"/>' +
    hoja(60, 118, 35, 0.9) + hoja(250, 96, 150, 0.85) + hoja(262, 312, -35, 0.95) + hoja(30, 300, -140, 0.9) + hoja(118, 60, 0, 0.6) + hoja(190, 372, 200, 0.7) +
    girasol(36, 46, 66, 12) + girasol(262, 34, 52, -16) + girasol(150, -4, 32, 28) +
    girasol(304, 190, 58, 22) + girasol(-2, 212, 44, -12) +
    girasol(22, 396, 68, 26) + girasol(260, 402, 60, -22) + girasol(148, 418, 36, 4) +
    '</svg>';
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}


// 1 color = sólido, 2+ = degradado lineal en ese orden — mismo criterio que
// fondoCss() en el generador de cartones (backend/render/sheetTemplate.js).
function cartonFondoCss(colores) {
  if (!colores || !colores.length) return '#1e293b';
  if (colores.length === 1) return colores[0];
  return `linear-gradient(135deg, ${colores.join(', ')})`;
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
}
function mezclarColor(hexBase, hexColor, t) {
  const [r1, g1, b1] = hexToRgb(hexBase);
  const [r2, g2, b2] = hexToRgb(hexColor);
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
// Luminancia percibida — > 235 es "blanco o casi blanco".
function esCasiBlanco(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 235;
}
// Fondo real del cartón para un tema: usa tema.cartonFondo tal cual, SALVO
// que sea blanco/casi blanco puro (43 de los 62 temas del generador lo son
// — ahí tenía sentido porque el header/borde de color ya llevaban la
// personalidad del tema sobre una hoja física impresa). En la app, un
// cartón blanco al lado de otros temas se ve como si el tema no cambiara
// nada — acá se reemplaza por un tinte suave derivado del propio borde y
// primer color del encabezado, para que TODOS los temas se noten también
// en el fondo del cartón, no solo en el encabezado.
function fondoCartonReal(tema) {
  const colores = tema.cartonFondo;
  if (colores.length === 1 && esCasiBlanco(colores[0])) {
    const c1 = mezclarColor('#ffffff', tema.bordeColor, 0.22);
    const c2 = mezclarColor('#ffffff', tema.headerColores[0], 0.16);
    return `linear-gradient(135deg, ${c1}, ${c2})`;
  }
  return cartonFondoCss(colores);
}

// >>> FONDOS_ILUSTRADOS
// Fondos ilustrados para TODOS los temas de cartón (21 de septiembre): igual
// que "Flores Amarillas", cada tema lleva su propia ilustración dibujada en SVG
// (sin imágenes externas) — dinosaurios con huellas y helechos, piratas con
// calaveras y anclas, casino con naipes y fichas... — sobre un degradé propio,
// con casillas translúcidas para que el dibujo se vea entre los números.
// Cada fondo se genera una sola vez y solo cuando el tema se usa (getter con
// caché), así que sumar temas no pesa al cargar la app.
function fiRng(semilla) {
  let s = (semilla >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function fiHash(t) {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const fiN = (n) => Math.round(n * 10) / 10;
const fiTrazo = (c) => mezclarColor(c, '#000000', 0.32);
const fiLuz = (c) => mezclarColor(c, '#ffffff', 0.55);

// Posiciones sobre el marco del cartón: 4 esquinas grandes + 4 bordes medios
// (lo que queda a la vista alrededor de la grilla) y ítems extra en las orillas.
function fiPosiciones(r, n) {
  const p = [[20, 30, 1.95], [282, 26, 1.8], [24, 396, 1.95], [278, 400, 1.8], [150, 2, 1.05], [150, 420, 1.05], [-4, 208, 1.15], [304, 214, 1.15]]
    .map(([x, y, s]) => ({ x, y, s, rot: r() * 360 }));
  for (let i = 0; i < n; i++) {
    const lado = Math.floor(r() * 4);
    let x; let y;
    if (lado === 0) { x = -6 + r() * 50; y = r() * 420; }
    else if (lado === 1) { x = 256 + r() * 50; y = r() * 420; }
    else if (lado === 2) { x = r() * 300; y = -6 + r() * 56; }
    else { x = r() * 300; y = 364 + r() * 64; }
    p.push({ x, y, s: 0.65 + r() * 0.6, rot: r() * 360 });
  }
  return p;
}

const fiEstrella = (c, st, puntas, R, rr) => {
  let pts = '';
  for (let i = 0; i < puntas * 2; i++) {
    const a = (Math.PI / puntas) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? R : rr;
    pts += fiN(Math.cos(a) * rad) + ',' + fiN(Math.sin(a) * rad) + ' ';
  }
  return '<polygon points="' + pts + '" fill="' + c + '" stroke="' + st + '" stroke-width="1.2" stroke-linejoin="round"/>';
};
const fiP = (d, fill, st, w) => '<path d="' + d + '" fill="' + fill + '" stroke="' + (st || 'none') + '" stroke-width="' + (w || 1.3) + '" stroke-linejoin="round" stroke-linecap="round"/>';
const fiL = (d, st, w) => '<path d="' + d + '" fill="none" stroke="' + st + '" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round"/>';
const fiC = (x, y, r, fill, st, w) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '"' + (st ? ' stroke="' + st + '" stroke-width="' + (w || 1.2) + '"' : '') + '/>';
const fiE = (x, y, rx, ry, fill, st, rot) => '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" fill="' + fill + '"' + (st ? ' stroke="' + st + '" stroke-width="1.2"' : '') + (rot ? ' transform="rotate(' + rot + ' ' + x + ' ' + y + ')"' : '') + '/>';
const fiR = (x, y, w, h, fill, st, rx) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (rx || 0) + '" fill="' + fill + '"' + (st ? ' stroke="' + st + '" stroke-width="1.2"' : '') + '/>';

// Cada ítem se dibuja centrado en (0,0), ~44px a escala 1. (c, c2) = colores
// del tema; st = trazo oscuro. Los ítems "naturales" (pino, calavera...) usan
// sus colores propios.
const FI_ITEMS = {
  // ---- flores y jardín
  flor: (c, c2, st) => { let p = ''; for (let i = 0; i < 5; i++) p += '<ellipse cx="0" cy="-15" rx="9.5" ry="15" transform="rotate(' + (i * 72) + ')"/>'; return '<g fill="' + c + '" stroke="' + st + '" stroke-width="1.2">' + p + '</g>' + fiC(0, 0, 7, c2, st, 1); },
  margarita: (c, c2, st) => { let p = ''; for (let i = 0; i < 10; i++) p += '<ellipse cx="0" cy="-16" rx="4.5" ry="10" transform="rotate(' + (i * 36) + ')"/>'; return '<g fill="' + fiLuz(c) + '" stroke="' + st + '" stroke-width="1">' + p + '</g>' + fiC(0, 0, 6.5, c, st, 1); },
  rosa: (c, c2, st) => fiC(0, 0, 19, c, st, 1.4) + fiL('M0 0 C7 -2 7 -9 0 -9 C-9 -9 -11 2 -2 9 C9 13 18 2 15 -7', st, 1.7) + fiP('M-14 14 C-24 12 -26 22 -14 24Z M14 14 C24 12 26 22 14 24Z', '#16a34a', '#14532d', 1),
  tulipan: (c, c2, st) => fiL('M0 6 L0 26', '#16a34a', 3.5) + fiP('M0 22 C-14 20 -18 8 -10 6Z', '#16a34a', '#14532d', 1) + fiP('M-13 -4 C-13 -22 -5 -25 0 -16 C5 -25 13 -22 13 -4 C13 9 -13 9 -13 -4Z', c, st, 1.4) + fiP('M0 -16 C-4 -8 -4 0 0 6 C4 0 4 -8 0 -16Z', c2, st, 0.8),
  hibisco: (c, c2, st) => { let p = ''; for (let i = 0; i < 5; i++) p += '<ellipse cx="0" cy="-15" rx="12.5" ry="17" transform="rotate(' + (i * 72) + ')"/>'; return '<g fill="' + c + '" stroke="' + st + '" stroke-width="1.2">' + p + '</g>' + fiC(0, 0, 6, c2, st, 1) + fiL('M0 0 L14 -16', '#facc15', 2.4) + fiC(14, -16, 2.4, '#facc15'); },
  lavanda: (c, c2, st) => { let p = fiL('M0 26 L0 -22', '#4d7c0f', 2.4); for (let i = 0; i < 6; i++) p += fiE(-5, -18 + i * 6, 3.8, 5.6, c, st, -20) + fiE(5, -15 + i * 6, 3.8, 5.6, c, st, 20); return p; },
  hoja: (c, c2, st) => '<g transform="translate(-26 0)">' + fiP('M0 0 C12 -22 40 -22 52 0 C40 22 12 22 0 0Z', c, st, 1.3) + fiL('M4 0 L48 0', st, 1.4) + '</g>',
  arce: (c, c2, st) => fiP('M0 -24 L5 -12 L14 -16 L11 -4 L24 -6 L14 4 L18 10 L4 8 L4 24 L-4 24 L-4 8 L-18 10 L-14 4 L-24 -6 L-11 -4 L-14 -16 L-5 -12Z', c, st, 1.4),
  helecho: (c, c2, st) => { let p = fiL('M0 26 C2 6 -2 -10 0 -26', st, 2); for (let i = 0; i < 7; i++) { const y = 20 - i * 6.6; const l = 15 - i * 1.6; p += fiE(-l / 2 - 2, y, l / 2, 3, c, st, -25) + fiE(l / 2 + 2, y - 2, l / 2, 3, c, st, 25); } return p; },
  // ---- naturaleza
  hongo: (c, c2, st) => fiP('M-8 6 L-6 22 L6 22 L8 6Z', '#fef3c7', '#92400e', 1.1) + fiP('M-26 6 C-26 -22 26 -22 26 6Z', c, st, 1.4) + fiC(-11, -6, 3.6, '#fff') + fiC(6, -11, 4.2, '#fff') + fiC(14, -1, 2.8, '#fff'),
  pino: (c, c2, st) => fiP('M0 -24 L14 -6 L7 -6 L18 10 L9 10 L22 26 L-22 26 L-9 10 L-18 10 L-7 -6 L-14 -6Z', '#15803d', '#14532d', 1.3) + fiR(-3, 26, 6, 7, '#78350f') + '<g transform="translate(0 -26) scale(0.42)">' + fiEstrella(c, st, 5, 22, 9) + '</g>',
  bellota: (c, c2, st) => fiP('M-12 -2 C-12 20 12 20 12 -2Z', '#b45309', '#78350f', 1.2) + fiP('M-15 -2 C-15 -18 15 -18 15 -2Z', '#78350f', '#451a03', 1.2) + fiL('M0 -16 L0 -24', '#78350f', 3),
  luciernaga: (c) => fiC(0, 0, 13, '#fde047').replace('/>', ' opacity="0.22"/>') + fiC(0, 0, 6, '#fde047').replace('/>', ' opacity="0.45"/>') + fiC(0, 0, 2.6, '#fef9c3'),
  cactus: (c, c2, st) => fiL('M-6 4 L-15 4 L-15 -8', '#16a34a', 7.5) + fiL('M6 -2 L15 -2 L15 -14', '#16a34a', 7.5) + fiR(-7, -24, 14, 48, '#16a34a', '#14532d', 7) + fiC(0, -24, 3.2, c) + fiL('M-2 -12 L-2 8 M3 -14 L3 6', '#14532d', 0.9),
  palmera: (c, c2, st) => { let l = ''; for (let i = 0; i < 5; i++) l += '<g transform="translate(0 -14) rotate(' + (-100 + i * 50) + ')">' + fiP('M0 0 C8 -8 26 -6 34 6 C22 0 8 0 0 0Z', '#16a34a', '#14532d', 1) + '</g>'; return fiP('M-3 24 C-2 8 4 -2 2 -14 L6 -14 C8 0 4 10 5 24Z', '#92400e', '#451a03', 1) + l + fiC(-4, -12, 3.4, '#78350f') + fiC(5, -10, 3.4, '#78350f'); },
  pina: (c, c2, st) => { let hh = ''; for (let i = -2; i <= 2; i++) hh += fiP('M0 -14 C' + (i * 6) + ' -24 ' + (i * 9) + ' -30 ' + (i * 11) + ' -32 C' + (i * 4) + ' -24 ' + (i * 2) + ' -18 0 -14Z', '#16a34a', '#14532d', 0.9); return hh + fiE(0, 6, 15, 20, '#f59e0b', '#92400e') + fiL('M-12 -6 L12 18 M-14 4 L6 22 M12 -6 L-12 18 M14 4 L-6 22', '#92400e', 1); },
  sol: (c, c2, st) => { let r = ''; for (let i = 0; i < 12; i++) r += '<path d="M0 -21 L4 -30 L-4 -30Z" transform="rotate(' + (i * 30) + ')"/>'; return '<g fill="' + c2 + '" stroke="' + st + '" stroke-width="0.9">' + r + '</g>' + fiC(0, 0, 17, c, st, 1.4) + fiC(-5, -5, 4, '#fff').replace('/>', ' opacity="0.5"/>'); },
  montana: (c, c2, st) => fiP('M-28 22 L-4 -22 L8 -4 L14 -12 L30 22Z', c, st, 1.4) + fiP('M-4 -22 L-12 -8 L-6 -12 L-2 -6 L4 -12 L8 -4Z', '#f8fafc', '#94a3b8', 0.9),
  // ---- mar
  ola: (c) => fiL('M-40 -6 Q-30 -18 -20 -6 T0 -6 T20 -6 T40 -6', c, 4) + fiL('M-40 6 Q-30 -6 -20 6 T0 6 T20 6 T40 6', c, 3).replace('/>', ' opacity="0.7"/>'),
  burbuja: (c) => '<circle r="16" fill="' + c + '" fill-opacity="0.14" stroke="' + c + '" stroke-width="2.4"/>' + fiC(-6, -6, 3.5, '#fff').replace('/>', ' opacity="0.8"/>'),
  concha: (c, c2, st) => fiP('M0 20 C-26 10 -26 -14 0 -22 C26 -14 26 10 0 20Z', c, st, 1.3) + fiL('M0 20 L0 -20 M0 20 L-14 -14 M0 20 L14 -14', st, 1.1),
  estrellamar: (c, c2, st) => fiEstrella(c, st, 5, 25, 11) + fiC(0, 0, 3, c2) + fiC(0, -13, 1.6, c2) + fiC(12, -4, 1.6, c2) + fiC(-12, -4, 1.6, c2),
  pez: (c, c2, st) => fiE(-2, 0, 17, 11, c, st) + fiP('M14 0 L27 -10 L27 10Z', c2, st, 1.2) + fiC(-9, -3, 2.6, '#fff') + fiC(-9, -3, 1.1, '#0f172a') + fiL('M-2 -10 C2 -4 2 4 -2 10', st, 1),
  sombrilla: (c, c2, st) => fiL('M0 -4 L0 26', '#78350f', 3) + fiP('M-26 0 A26 26 0 0 1 26 0Z', c, st, 1.4) + fiP('M-9 0 A26 26 0 0 1 0 -26 A26 26 0 0 1 9 0Z', c2, st, 1) + fiL('M-26 0 Q-13 6 0 0 Q13 6 26 0', st, 1.2),
  helado: (c, c2, st) => fiP('M-12 2 L0 30 L12 2Z', '#d97706', '#92400e', 1.2) + fiC(0, -4, 14, c, st, 1.3) + fiC(0, -18, 11, c2, st, 1.3) + fiC(0, -30, 3.6, '#dc2626'),
  barco: (c, c2, st) => fiL('M0 -26 L0 12', '#78350f', 2.4) + fiP('M2 -24 L24 6 L2 6Z', '#f8fafc', '#94a3b8', 1) + fiP('M-2 -18 L-16 6 L-2 6Z', '#e2e8f0', '#94a3b8', 1) + fiP('M-22 10 L22 10 L14 22 L-14 22Z', c, st, 1.3) + fiP('M0 -26 L10 -22 L0 -18Z', c2, st, 0.8),
  ancla: (c, c2, st) => fiC(0, -19, 4.5, 'none', c, 3) + fiL('M0 -14 L0 20 M-10 -7 L10 -7 M-22 6 C-20 22 20 22 22 6', c, 3.2) + fiL('M-26 8 L-21 3 L-16 9 M26 8 L21 3 L16 9', c, 3),
  // ---- fiestas
  globo: (c, c2, st) => fiE(0, -6, 14, 18, c, st) + fiP('M-3 12 L3 12 L0 17Z', c, st, 1) + fiL('M0 17 C-7 26 7 32 0 42', st, 1.2) + fiE(-5, -13, 3, 5, '#fff', null, 25).replace('/>', ' opacity="0.5"/>'),
  papel: (c) => fiR(-9, -4, 18, 8, c, null, 2),
  punto: (c) => fiC(0, 0, 6, c),
  serpentina: (c) => fiL('M-24 0 C-16 -14 -8 14 0 0 C8 -14 16 14 24 0', c, 4),
  gorrofiesta: (c, c2, st) => fiP('M0 -22 L18 16 L-18 16Z', c, st, 1.4) + fiC(-5, 2, 3, c2) + fiC(5, -4, 3, c2) + fiC(6, 9, 3, c2) + fiC(0, -24, 5, c2, st, 1) + fiL('M-18 16 Q0 22 18 16', st, 1.4),
  pastel: (c, c2, st) => fiR(-21, 2, 42, 20, c, st, 3) + fiR(-21, -8, 42, 11, c2, st, 3) + fiR(-2, -22, 4, 14, '#fde68a', st, 1) + fiE(0, -25, 3, 4.6, '#f97316') + fiL('M-21 12 Q-14 8 -7 12 T7 12 T21 12', '#fff', 2),
  regalo: (c, c2, st) => fiR(-20, -4, 40, 26, c, st, 2) + fiR(-4, -4, 8, 26, c2) + fiR(-22, -14, 44, 11, c, st, 2) + fiR(-4, -14, 8, 11, c2) + fiL('M0 -14 C-14 -32 -22 -18 0 -14 C22 -18 14 -32 0 -14Z', c2, 3),
  caramelo: (c, c2, st) => fiP('M-12 0 L-27 -11 L-27 11Z M12 0 L27 -11 L27 11Z', c2, st, 1.2) + fiC(0, 0, 14, c, st, 1.4) + fiL('M-6 -11 Q0 0 -6 11 M5 -12 Q10 0 5 12', '#fff', 2.4),
  piruleta: (c, c2, st) => fiR(-2, 8, 4, 22, '#f8fafc', '#94a3b8', 1) + fiC(0, -6, 17, c, st, 1.4) + fiL('M0 -6 C4 -6 4 -11 0 -11 C-7 -11 -8 -2 -1 2 C8 5 14 -3 11 -10', c2, 3),
  cupcake: (c, c2, st) => fiP('M-14 4 L-11 24 L11 24 L14 4Z', c2, st, 1.3) + fiL('M-6 6 L-5 22 M0 6 L0 22 M6 6 L5 22', st, 1) + fiP('M-17 4 C-22 -12 22 -12 17 4Z', c, st, 1.4) + fiC(0, -14, 4, '#dc2626', '#7f1d1d', 1),
  mascara: (c, c2, st) => fiP('M-27 -4 C-18 -18 -6 -12 0 -12 C6 -12 18 -18 27 -4 C23 10 10 12 0 7 C-10 12 -23 10 -27 -4Z', c, st, 1.4) + fiE(-11, -3, 6.5, 4, '#0f172a') + fiE(11, -3, 6.5, 4, '#0f172a') + fiL('M-22 -12 L-30 -26 M22 -12 L30 -26', c2, 2.6) + fiC(0, -4, 2.4, c2),
  pluma: (c, c2, st) => fiP('M0 -27 C17 -14 17 9 0 27 C-17 9 -17 -14 0 -27Z', c, st, 1.3) + fiL('M0 -24 L0 30', st, 1.5) + fiL('M0 -10 L9 -16 M0 0 L11 -8 M0 10 L9 3 M0 -10 L-9 -16 M0 0 L-11 -8 M0 10 L-9 3', c2, 1.2),
  flordelis: (c, c2, st) => fiP('M0 -25 C9 -14 9 -3 0 8 C-9 -3 -9 -14 0 -25Z', c, st, 1.3) + fiP('M-3 6 C-19 -14 -27 2 -13 9 C-8 10 -4 9 -2 7Z', c, st, 1.3) + fiP('M3 6 C19 -14 27 2 13 9 C8 10 4 9 2 7Z', c, st, 1.3) + fiR(-11, 10, 22, 5, c2, st, 1.5) + fiP('M-8 15 L0 26 L8 15Z', c, st, 1.1),
  corona: (c, c2, st) => fiP('M-23 15 L-25 -13 L-11 0 L0 -20 L11 0 L25 -13 L23 15Z', c, st, 1.4) + fiR(-23, 15, 46, 7, c2, st, 1.5) + fiC(-25, -14, 2.8, c2) + fiC(0, -21, 2.8, c2) + fiC(25, -14, 2.8, c2) + fiC(0, 6, 3, '#dc2626', st, 0.8),
  fuego: (c, c2, st) => { let l = ''; for (let i = 0; i < 12; i++) l += '<path d="M0 -8 L0 -22" transform="rotate(' + (i * 30) + ')"/>' + '<circle cx="0" cy="-27" r="2.3" transform="rotate(' + (i * 30) + ')"/>'; return '<g stroke="' + c + '" stroke-width="2.6" stroke-linecap="round" fill="' + c2 + '">' + l + '</g>' + fiC(0, 0, 3.4, c2); },
  copa: (c, c2, st) => fiP('M-9 -24 L9 -24 L7 4 C6 11 -6 11 -7 4Z', c, st, 1.3).replace('fill="' + c + '"', 'fill="' + c + '" fill-opacity="0.4"') + fiL('M0 10 L0 24 M-10 24 L10 24', st, 2.6) + fiC(-2, -8, 1.6, '#fff') + fiC(2, -15, 1.3, '#fff') + fiC(1, -3, 1.2, '#fff'),
  huevo: (c, c2, st) => fiE(0, 0, 16, 21, c, st) + fiL('M-15 4 L-9 -3 L-3 4 L3 -3 L9 4 L15 -3', c2, 3) + fiC(-6, 12, 2.2, c2) + fiC(6, 12, 2.2, c2) + fiC(0, -12, 2.4, c2),
  conejo: (c, c2, st) => fiE(-8, -19, 5, 13, '#fff7ed', st) + fiE(8, -19, 5, 13, '#fff7ed', st) + fiE(-8, -19, 2.4, 9, '#fbcfe8') + fiE(8, -19, 2.4, 9, '#fbcfe8') + fiC(0, 4, 16, '#fff7ed', st, 1.3) + fiC(-6, 1, 1.8, '#0f172a') + fiC(6, 1, 1.8, '#0f172a') + fiC(0, 7, 2.6, '#f9a8d4'),
  mariposa: (c, c2, st) => fiE(-13, -8, 13, 15, c, st, -22) + fiE(13, -8, 13, 15, c, st, 22) + fiE(-10, 12, 8, 10, c2, st, 18) + fiE(10, 12, 8, 10, c2, st, -18) + fiR(-1.6, -14, 3.2, 30, '#1e293b', null, 1.6) + fiL('M0 -14 L-6 -24 M0 -14 L6 -24', '#1e293b', 1.2),
  // ---- historia y aventura
  craneo: (c, c2, st) => fiL('M-22 -18 L22 22 M22 -18 L-22 22', '#e7e5e4', 5) + fiP('M-16 4 C-20 -16 -8 -24 0 -24 C8 -24 20 -16 16 4 L10 8 L10 16 L-10 16 L-10 8Z', '#f5f5f4', '#292524', 1.4) + fiC(-7, 0, 4.6, '#1c1917') + fiC(7, 0, 4.6, '#1c1917') + fiP('M0 6 L-2.6 11 L2.6 11Z', '#1c1917'),
  moneda: (c, c2, st) => fiC(0, 0, 21, '#fbbf24', '#92400e', 1.5) + fiC(0, 0, 15, 'none', '#b45309', 1.5) + '<g transform="scale(0.55)">' + fiEstrella('#f59e0b', '#92400e', 5, 22, 9) + '</g>',
  huella: (c, c2, st) => fiE(0, 8, 13, 11, c) + fiC(-15, -6, 5.5, c) + fiC(-5, -16, 5.5, c) + fiC(5, -16, 5.5, c) + fiC(15, -6, 5.5, c),
  huelladino: (c, c2, st) => '<g fill="' + c + '" stroke="' + st + '" stroke-width="1">' + fiP('M0 24 L-6 -4 L0 -24 L6 -4Z', c, st, 1) + '<g transform="rotate(-32 0 24)">' + fiP('M0 24 L-5 -2 L0 -20 L5 -2Z', c, st, 1) + '</g><g transform="rotate(32 0 24)">' + fiP('M0 24 L-5 -2 L0 -20 L5 -2Z', c, st, 1) + '</g></g>',
  huevodino: (c, c2, st) => fiE(0, 0, 16, 21, '#fef3c7', '#a16207') + fiC(-6, -6, 3.4, c) + fiC(6, 4, 4.2, c) + fiC(-4, 12, 2.6, c) + fiC(5, -13, 2.2, c),
  hueso: (c, c2, st) => fiR(-17, -4, 34, 8, '#fef3c7', '#a16207', 3) + fiC(-19, -5, 5, '#fef3c7', '#a16207', 1.2) + fiC(-19, 5, 5, '#fef3c7', '#a16207', 1.2) + fiC(19, -5, 5, '#fef3c7', '#a16207', 1.2) + fiC(19, 5, 5, '#fef3c7', '#a16207', 1.2),
  carpa: (c, c2, st) => fiP('M-26 6 L0 -20 L26 6Z', c, st, 1.4) + fiP('M-9 6 L0 -20 L9 6Z', c2, st, 1) + fiR(-26, 6, 52, 17, c2, st, 1) + fiP('M-7 23 L0 10 L7 23Z', '#7f1d1d', st, 1) + fiL('M0 -20 L0 -30', st, 2) + fiP('M0 -30 L10 -27 L0 -24Z', '#facc15', st, 0.8),
  payaso: (c, c2, st) => fiC(-21, -8, 9, c, st, 1) + fiC(21, -8, 9, c, st, 1) + fiC(0, 0, 19, '#fde68a', st, 1.3) + fiC(0, 3, 5.2, '#dc2626', '#7f1d1d', 1) + fiC(-7, -4, 2.4, '#0f172a') + fiC(7, -4, 2.4, '#0f172a') + fiL('M-9 10 Q0 18 9 10', '#dc2626', 2.4),
  gorropayaso: (c, c2, st) => fiP('M0 -26 L19 18 L-19 18Z', c, st, 1.4) + fiC(-5, 4, 3.2, c2) + fiC(5, -5, 3.2, c2) + fiC(7, 10, 3.2, c2) + fiC(0, -27, 5.5, c2, st, 1) + fiL('M-19 18 Q0 25 19 18', c2, 3),
  pop: (c, c2, st) => fiEstrella(c, st, 12, 25, 15) + fiEstrella(c2, 'none', 12, 17, 10).replace('stroke-width="1.2"', 'stroke-width="0"'),
  rayo: (c, c2, st) => fiP('M5 -26 L-13 4 L-2 4 L-7 26 L14 -8 L3 -8Z', c, st, 1.4),
  // ---- espacio y tecnología
  planeta: (c, c2, st) => '<g transform="rotate(-22)">' + fiE(0, 0, 33, 9, 'none', null).replace('fill="none"', 'fill="none" stroke="' + c2 + '" stroke-width="3.4"') + '</g>' + fiC(0, 0, 16, c, st, 1.4) + fiL('M-13 -6 Q0 -2 13 -8 M-15 4 Q0 8 15 2', st, 1) + '<path d="M-31 5 A33 9 -22 0 0 31 -5" fill="none" stroke="' + c2 + '" stroke-width="3.4"/>',
  cohete: (c, c2, st) => fiP('M-6 14 L-14 24 L-6 22Z M6 14 L14 24 L6 22Z', c2, st, 1.1) + fiP('M0 -27 C13 -14 13 6 9 16 L-9 16 C-13 6 -13 -14 0 -27Z', '#f1f5f9', st, 1.4) + fiC(0, -6, 5.4, c, st, 1.2) + fiP('M-5 16 L0 30 L5 16Z', '#f97316', '#c2410c', 1),
  ovni: (c, c2, st) => fiP('M-12 -2 C-12 -18 12 -18 12 -2Z', '#bae6fd', st, 1.2) + fiE(0, 2, 27, 9, c, st) + fiC(-14, 3, 2.2, '#fde047') + fiC(0, 5, 2.2, '#fde047') + fiC(14, 3, 2.2, '#fde047'),
  luna: (c, c2, st) => fiP('M2 -24 A24 24 0 1 0 24 6 A19 19 0 1 1 2 -24Z', c, st, 1.3),
  estrella: (c, c2, st) => fiEstrella(c, st, 5, 22, 9),
  chispa: (c, c2, st) => fiP('M0 -22 Q3 -3 22 0 Q3 3 0 22 Q-3 3 -22 0 Q-3 -3 0 -22Z', c, st, 1),
  pixel: (c) => '<g fill="' + c + '"><rect x="-4" y="-14" width="8" height="8"/><rect x="-12" y="-6" width="8" height="8"/><rect x="-4" y="-6" width="8" height="8"/><rect x="4" y="-6" width="8" height="8"/><rect x="-4" y="2" width="8" height="8"/><rect x="-12" y="10" width="8" height="6"/><rect x="4" y="10" width="8" height="6"/></g>',
  joystick: (c, c2, st) => fiR(-21, 8, 42, 15, c, st, 4) + fiL('M0 8 L0 -10', '#e5e7eb', 5) + fiC(0, -14, 9.5, c2, st, 1.3) + fiC(-13, 15, 2.6, '#fde047') + fiC(13, 15, 2.6, '#f472b6'),
  moneda2: (c) => fiC(0, 0, 18, c),
  engranaje: (c, c2, st) => { let d = ''; for (let i = 0; i < 8; i++) d += '<rect x="-4" y="-25" width="8" height="10" rx="1.5" transform="rotate(' + (i * 45) + ')"/>'; return '<g fill="' + c + '" stroke="' + st + '" stroke-width="1.1">' + d + '</g>' + fiC(0, 0, 18, c, st, 1.3) + fiC(0, 0, 7, 'none', st, 2.4); },
  chip: (c, c2, st) => { let p = ''; for (let i = -2; i <= 2; i++) p += fiR(-3, i * 8 - 2, 6, 4, c2) .replace('x="-3"', 'x="-24"') + fiR(18, i * 8 - 2, 6, 4, c2); return p + fiR(-18, -18, 36, 36, c, st, 4) + fiR(-9, -9, 18, 18, 'none', st, 2) + fiC(-13, -13, 2, c2); },
  robot: (c, c2, st) => fiL('M0 -16 L0 -26', st, 2) + fiC(0, -27, 3, '#f87171') + fiR(-19, -16, 38, 32, c, st, 6) + fiC(-8, -3, 5.4, c2, st, 1) + fiC(8, -3, 5.4, c2, st, 1) + fiR(-10, 7, 20, 5, '#0f172a', null, 2) + fiR(-24, -4, 5, 10, c2, st, 2) + fiR(19, -4, 5, 10, c2, st, 2),
  // ---- casino y elegancia
  ficha: (c, c2, st) => fiC(0, 0, 22, c, st, 1.4) + '<circle r="17" fill="none" stroke="#fff" stroke-width="3.2" stroke-dasharray="6 5"/>' + fiC(0, 0, 10, c2, st, 1.2),
  pica: (c, c2, st) => fiP('M0 -22 C-6 -10 -22 -6 -22 8 C-22 17 -11 19 -6 12 C-6 18 -8 22 -11 25 L11 25 C8 22 6 18 6 12 C11 19 22 17 22 8 C22 -6 6 -10 0 -22Z', c, st, 1.3),
  trebol: (c, c2, st) => fiC(0, -11, 9.5, c, st, 1.2) + fiC(-10, 5, 9.5, c, st, 1.2) + fiC(10, 5, 9.5, c, st, 1.2) + fiP('M-3 6 C-3 16 -6 22 -9 25 L9 25 C6 22 3 16 3 6Z', c, st, 1.2),
  diamante: (c, c2, st) => fiP('M0 -25 L16 0 L0 25 L-16 0Z', c, st, 1.4),
  dado: (c, c2, st) => fiR(-18, -18, 36, 36, '#fff', '#0f172a', 6) + fiC(-9, -9, 3.2, c) + fiC(9, -9, 3.2, c) + fiC(0, 0, 3.2, c) + fiC(-9, 9, 3.2, c) + fiC(9, 9, 3.2, c),
  perla: (c) => fiC(0, 0, 12, '#f8fafc', '#cbd5e1', 1.2) + fiC(-4, -4, 3.6, '#fff'),
  gota: (c, c2, st) => fiP('M0 -24 C12 -8 16 0 16 8 C16 18 8 24 0 24 C-8 24 -16 18 -16 8 C-16 0 -12 -8 0 -24Z', c, st, 1.3) + fiE(-6, 8, 3, 6, '#fff', null, 15).replace('/>', ' opacity="0.5"/>'),
  gema: (c, c2, st) => fiP('M-20 -6 L-10 -20 L10 -20 L20 -6 L0 22Z', c, st, 1.4) + '<path d="M-20 -6 L20 -6 M-10 -20 L-5 -6 L0 22 M10 -20 L5 -6 L0 22" stroke="#fff" stroke-opacity="0.6" stroke-width="1" fill="none"/>',
  abanico: (c, c2, st) => { let l = ''; for (let i = 0; i < 7; i++) { const a = Math.PI * (i / 6); l += '<path d="M0 0 L' + fiN(-Math.cos(a) * 36) + ' ' + fiN(-Math.sin(a) * 36) + '"/>'; } return '<g stroke="' + c + '" stroke-width="2" fill="none" stroke-linecap="round" transform="translate(0 12)">' + l + '<path d="M-36 0 A36 36 0 0 1 36 0"/><path d="M-24 0 A24 24 0 0 1 24 0"/><path d="M-12 0 A12 12 0 0 1 12 0"/></g>'; },
  rombo: (c, c2, st) => fiP('M0 -24 L16 0 L0 24 L-16 0Z', 'none', c, 2.4) + fiP('M0 -11 L7.5 0 L0 11 L-7.5 0Z', c),
  aro: (c) => fiC(0, 0, 18, 'none', c, 2.6) + fiC(0, 0, 8, 'none', c, 1.6),
  cruz: (c) => fiL('M0 -16 L0 16 M-16 0 L16 0', c, 3),
  roseta: (c, c2, st) => { let d = ''; for (let i = 0; i < 8; i++) { const a = (Math.PI / 4) * i; d += fiC(fiN(Math.cos(a) * 26), fiN(Math.sin(a) * 26), 3.2, c2); } return d + fiC(0, 0, 22, c, st, 1.2) + fiC(0, 0, 15, c2) + fiC(0, 0, 9, c) + fiC(0, 0, 3.5, '#fff'); },
  nazar: (c, c2, st) => fiC(0, 0, 23, '#1d4ed8', '#1e3a8a', 1.4) + fiC(0, 0, 16.5, '#f8fafc') + fiC(0, 0, 10.5, '#38bdf8') + fiC(0, 0, 5, '#0f172a'),
  // ---- otros
  corazon: (c, c2, st) => fiP('M0 22 C-32 -2 -26 -26 -11 -26 C-4 -26 0 -20 0 -16 C0 -20 4 -26 11 -26 C26 -26 32 -2 0 22Z', c, st, 1.4) + fiE(-11, -13, 5, 3, '#fff', null, -30).replace('/>', ' opacity="0.5"/>'),
  copo: (c) => { const brazo = '<path d="M0 -24 L0 24 M-6 -17 L0 -11 L6 -17 M-6 17 L0 11 L6 17"/>'; return '<g stroke="' + c + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none">' + brazo + '<g transform="rotate(60)">' + brazo + '</g><g transform="rotate(120)">' + brazo + '</g></g>'; },
  munecodenieve: (c, c2, st) => fiC(0, 14, 13, '#f8fafc', '#94a3b8', 1.2) + fiC(0, -6, 10, '#f8fafc', '#94a3b8', 1.2) + fiP('M-9 -14 L9 -14 L7 -26 L-7 -26Z', c2, st, 1.1) + fiR(-12, -16, 24, 4, c2, st, 1) + fiC(-3.5, -8, 1.3, '#0f172a') + fiC(3.5, -8, 1.3, '#0f172a') + fiP('M0 -5 L9 -3 L0 -2Z', '#f97316') + fiC(0, 12, 1.4, '#0f172a') + fiC(0, 18, 1.4, '#0f172a'),
  campana: (c, c2, st) => fiP('M-14 12 C-14 -2 -12 -16 0 -18 C12 -16 14 -2 14 12Z', c, st, 1.4) + fiR(-18, 12, 36, 4, c, st, 2) + fiC(0, 21, 3.6, c2, st, 1) + fiC(0, -20, 2.6, c2),
  baston: (c) => fiL('M6 26 L6 -8 C6 -24 -16 -24 -16 -8', '#f8fafc', 9) + '<path d="M6 26 L6 -8 C6 -24 -16 -24 -16 -8" fill="none" stroke="' + c + '" stroke-width="9" stroke-dasharray="5 6"/>',
  bolanavidad: (c, c2, st) => fiC(0, 4, 17, c, st, 1.4) + fiR(-4, -16, 8, 6, '#fbbf24', '#92400e', 1) + fiL('M0 -16 C-4 -24 4 -24 0 -30', '#fbbf24', 1.6) + fiL('M-15 4 Q0 12 15 4', c2, 2.4) + fiE(-7, -3, 3.4, 6, '#fff', null, 30).replace('/>', ' opacity="0.45"/>'),
  acebo: (c, c2, st) => fiP('M0 4 C-10 -14 -30 -6 -26 8 C-14 14 -4 10 0 4Z', '#15803d', '#14532d', 1.2) + fiP('M0 4 C10 -14 30 -6 26 8 C14 14 4 10 0 4Z', '#15803d', '#14532d', 1.2) + fiC(-5, 8, 5, '#dc2626', '#7f1d1d', 1) + fiC(5, 8, 5, '#dc2626', '#7f1d1d', 1) + fiC(0, 15, 5, '#dc2626', '#7f1d1d', 1),
  fantasma: (c, c2, st) => fiP('M-16 20 L-16 -6 C-16 -26 16 -26 16 -6 L16 20 L10 14 L4 20 L-2 14 L-8 20 L-12 14Z', '#f8fafc', '#94a3b8', 1.3) + fiE(-6, -6, 3, 4.5, '#1e293b') + fiE(6, -6, 3, 4.5, '#1e293b') + fiE(0, 5, 3.2, 4, '#1e293b'),
  telarana: (c) => { let l = ''; for (let i = 0; i < 6; i++) l += '<path d="M0 0 L' + fiN(Math.cos(i * Math.PI / 6) * 40) + ' ' + fiN(Math.sin(i * Math.PI / 6) * 40) + '"/>'; let a = ''; [12, 22, 32].forEach((r) => { let d = ''; for (let i = 0; i <= 6; i++) d += (i ? 'L' : 'M') + fiN(Math.cos(i * Math.PI / 6) * r) + ' ' + fiN(Math.sin(i * Math.PI / 6) * r); a += '<path d="' + d + '"/>'; }); return '<g stroke="' + c + '" stroke-width="1.2" fill="none" opacity="0.85" transform="translate(-12 -12)">' + l + a + '</g>'; },
  murcielago: (c) => fiP('M0 -2 C-5 -12 -17 -12 -28 -4 C-22 -2 -20 4 -16 5 C-12 3 -7 7 0 14 C7 7 12 3 16 5 C20 4 22 -2 28 -4 C17 -12 5 -12 0 -2Z', c) + fiC(-2.5, -3, 1.3, '#fde047') + fiC(2.5, -3, 1.3, '#fde047'),
  calabaza: (c, c2, st) => fiE(0, 0, 22, 17, c, st) + fiL('M-8 -16 C-12 -4 -12 4 -8 16 M8 -16 C12 -4 12 4 8 16 M0 -17 L0 17', st, 1.1) + fiL('M-2 -17 L-1 -25 L4 -26', '#4d7c0f', 3.2) + fiP('M-9 -2 L-5 -6 L-2 -1Z M2 -1 L5 -6 L9 -2Z', '#1c1917') + fiP('M-7 6 L-3 9 L0 6 L3 9 L7 6 L4 11 L-4 11Z', '#1c1917'),
  cuerno: (c, c2, st) => fiP('M-8 24 L0 -24 L8 24Z', '#fef9c3', '#ca8a04', 1.3) + fiL('M-6 14 L6 8 M-4 4 L4 -2 M-2 -8 L3 -12', c, 2.4) + fiEstrella(c2, st, 5, 6, 2.6).replace('<polygon', '<polygon transform="translate(12 -14)"'),
  arcoiris: () => '<g fill="none" stroke-width="4.2" stroke-linecap="round"><path d="M-28 12 A28 28 0 0 1 28 12" stroke="#ef4444"/><path d="M-23 12 A23 23 0 0 1 23 12" stroke="#f59e0b"/><path d="M-18 12 A18 18 0 0 1 18 12" stroke="#22c55e"/><path d="M-13 12 A13 13 0 0 1 13 12" stroke="#3b82f6"/></g>',
  nube: (c) => '<g fill="' + c + '" fill-opacity="0.95"><circle cx="-14" cy="4" r="11"/><circle cx="0" cy="-4" r="15"/><circle cx="15" cy="3" r="12"/><rect x="-25" y="4" width="50" height="11" rx="5.5"/></g>',
  osito: (c, c2, st) => fiC(-14, -13, 7, c, st, 1.2) + fiC(14, -13, 7, c, st, 1.2) + fiC(0, 0, 19, c, st, 1.4) + fiE(0, 6, 8, 6.5, c2, st) + fiC(-7, -3, 2.2, '#0f172a') + fiC(7, -3, 2.2, '#0f172a') + fiE(0, 3, 2.6, 2, '#0f172a'),
  chupon: (c, c2, st) => fiC(0, -14, 9, 'none', c, 3.4) + fiE(0, 2, 15, 8, c2, st) + fiP('M-5 8 C-5 20 5 20 5 8Z', c, st, 1.2),
  lazo: (c, c2, st) => fiP('M0 0 L-24 -14 C-28 -2 -28 6 -24 14Z M0 0 L24 -14 C28 -2 28 6 24 14Z', c, st, 1.3) + fiC(0, 0, 6.5, c2, st, 1.2) + fiP('M-3 6 L-9 24 L-3 20Z M3 6 L9 24 L3 20Z', c2, st, 1),
  anillos: (c, c2, st) => fiC(-9, 4, 14, 'none', c, 4.2) + fiC(9, 4, 14, 'none', c2, 4.2) + fiP('M9 -16 L14 -22 L9 -28 L4 -22Z', '#e0f2fe', '#38bdf8', 1),
  birrete: (c, c2, st) => fiP('M-15 6 L-15 20 C-7 27 7 27 15 20 L15 6 L0 14Z', '#334155', '#0f172a', 1.2) + fiP('M0 -16 L31 0 L0 16 L-31 0Z', '#1e293b', '#0f172a', 1.4) + fiL('M26 2 L26 20', c, 2.6) + fiC(26, 22, 3.4, c),
  libro: (c, c2, st) => fiP('M0 -14 C-10 -20 -22 -18 -27 -14 L-27 15 C-22 11 -10 9 0 15Z', '#fff', st, 1.3) + fiP('M0 -14 C10 -20 22 -18 27 -14 L27 15 C22 11 10 9 0 15Z', '#f8fafc', st, 1.3) + fiL('M-22 -8 C-14 -10 -8 -8 -4 -5 M-22 -1 C-14 -3 -8 -1 -4 2 M22 -8 C14 -10 8 -8 4 -5 M22 -1 C14 -3 8 -1 4 2', c, 1.3),
  manzana: (c, c2, st) => fiP('M0 -12 C-8 -20 -26 -14 -22 4 C-20 18 -8 24 0 20 C8 24 20 18 22 4 C26 -14 8 -20 0 -12Z', '#dc2626', '#7f1d1d', 1.4) + fiL('M0 -12 C0 -20 4 -24 8 -26', '#78350f', 3) + fiP('M4 -20 C10 -28 20 -24 18 -18 C12 -16 8 -18 4 -20Z', '#16a34a', '#14532d', 1) + fiE(-10, -2, 3, 6, '#fff', null, 20).replace('/>', ' opacity="0.4"/>'),
  lapiz: (c, c2, st) => '<g transform="rotate(-45)">' + fiR(-6, -22, 12, 38, '#fbbf24', '#b45309', 1) + fiP('M-6 16 L0 28 L6 16Z', '#fde68a', '#b45309', 1) + fiP('M-2 24 L0 28 L2 24Z', '#1e293b') + fiR(-6, -30, 12, 8, c, st, 2) + fiR(-6, -23, 12, 3, '#94a3b8') + '</g>',
  corbata: (c, c2, st) => fiP('M-7 -22 L7 -22 L4 -13 L-4 -13Z', c, st, 1.2) + fiP('M-4 -13 L4 -13 L11 20 L0 27 L-11 20Z', c, st, 1.3) + fiL('M-6 -2 L6 0 M-8 8 L8 10', c2, 2.4),
  bigote: (c, c2, st) => fiP('M0 2 C-6 -8 -18 -8 -27 0 C-20 -2 -14 3 -8 9 C-4 11 0 9 0 9 C0 9 4 11 8 9 C14 3 20 -2 27 0 C18 -8 6 -8 0 2Z', c, st, 1.3),
  copaTrofeo: (c, c2, st) => fiL('M-14 -14 C-27 -14 -25 -1 -12 -1 M14 -14 C27 -14 25 -1 12 -1', c, 3) + fiP('M-14 -22 L14 -22 C14 -4 8 6 0 8 C-8 6 -14 -4 -14 -22Z', c, st, 1.4) + fiR(-3, 8, 6, 8, c, st, 1) + fiR(-12, 16, 24, 6, c2, st, 2),
  balon: (c, c2, st) => fiC(0, 0, 21, '#fff', '#0f172a', 1.4) + fiP('M0 -8 L8 -2 L5 8 L-5 8 L-8 -2Z', '#0f172a') + fiL('M0 -8 L0 -20 M8 -2 L19 -6 M5 8 L12 17 M-5 8 L-12 17 M-8 -2 L-19 -6', '#0f172a', 1.6),
};

// Capas de fondo (se dibujan antes de los ítems).
function fiFondo(tipo, col, r) {
  let o = '';
  if (tipo === 'polvo') {
    for (let i = 0; i < 46; i++) o += fiC(fiN(r() * 300), fiN(r() * 420), fiN(0.8 + r() * 1.8), col[i % col.length]).replace('/>', ' opacity="' + fiN(0.35 + r() * 0.5) + '"/>');
  } else if (tipo === 'reticula') {
    let l = '';
    for (let i = -420; i < 720; i += 38) l += '<path d="M' + i + ' 0 L' + (i + 420) + ' 420 M' + (i + 420) + ' 0 L' + i + ' 420"/>';
    o += '<g stroke="' + col[0] + '" stroke-width="1.1" opacity="0.22" fill="none">' + l + '</g>';
  } else if (tipo === 'bandas') {
    let b = '';
    for (let i = -8; i < 12; i++) b += fiR(i * 46, -200, 23, 820, col[i & 1 ? 1 % col.length : 0]);
    o += '<g transform="rotate(-24 150 210)" opacity="0.18">' + b + '</g>';
  } else if (tipo === 'sol') {
    let rr = '';
    for (let i = 0; i < 16; i++) {
      const a1 = Math.PI + (Math.PI / 16) * i; const a2 = a1 + Math.PI / 32;
      rr += '<path d="M150 440 L' + fiN(150 + Math.cos(a1) * 520) + ' ' + fiN(440 + Math.sin(a1) * 520) + ' L' + fiN(150 + Math.cos(a2) * 520) + ' ' + fiN(440 + Math.sin(a2) * 520) + 'Z"/>';
    }
    o += '<g fill="' + col[0] + '" opacity="0.2">' + rr + '</g>' + fiC(150, 440, 90, col[1 % col.length]).replace('/>', ' opacity="0.42"/>') + fiC(150, 440, 58, col[0]).replace('/>', ' opacity="0.5"/>');
  } else if (tipo === 'mar') {
    [[300, 0.22], [335, 0.28], [372, 0.34]].forEach(([y, op], k) => { o += '<path d="M-10 ' + y + ' Q20 ' + (y - 16) + ' 50 ' + y + ' T110 ' + y + ' T170 ' + y + ' T230 ' + y + ' T290 ' + y + ' T350 ' + y + ' L350 430 L-10 430Z" fill="' + col[k % col.length] + '" opacity="' + op + '"/>'; });
  } else if (tipo === 'dunas') {
    [[320, 0.25], [360, 0.32]].forEach(([y, op], k) => { o += '<path d="M-10 ' + y + ' C60 ' + (y - 40) + ' 120 ' + (y + 10) + ' 190 ' + (y - 24) + ' C240 ' + (y - 44) + ' 290 ' + (y - 10) + ' 320 ' + (y - 16) + ' L320 430 L-10 430Z" fill="' + col[k % col.length] + '" opacity="' + op + '"/>'; });
    o += fiC(232, 62, 40, col[0]).replace('/>', ' opacity="0.3"/>');
  } else if (tipo === 'nieve') {
    for (let i = 0; i < 40; i++) o += fiC(fiN(r() * 300), fiN(r() * 420), fiN(1 + r() * 2.2), '#ffffff').replace('/>', ' opacity="' + fiN(0.4 + r() * 0.5) + '"/>');
    let m = 'M-10 420';
    for (let x = -10; x <= 310; x += 40) m += ' Q' + (x + 20) + ' ' + (388 - r() * 14) + ' ' + (x + 40) + ' 420';
    o += '<path d="' + m + ' L310 430 L-10 430Z" fill="#ffffff" opacity="0.55"/>';
  } else if (tipo === 'campo') {
    let b = '';
    for (let i = 0; i < 9; i++) b += fiR(0, i * 50, 300, 25, '#ffffff');
    o += '<g opacity="0.07">' + b + '</g><g fill="none" stroke="#ffffff" stroke-width="2.2" opacity="0.3"><rect x="10" y="10" width="280" height="400" rx="6"/><path d="M10 210 L290 210"/><circle cx="150" cy="210" r="46"/><rect x="80" y="10" width="140" height="56"/><rect x="80" y="354" width="140" height="56"/></g>';
  } else if (tipo === 'rombos') {
    let d = '';
    for (let y = -20; y < 440; y += 40) for (let x = -20 + ((y / 40) & 1 ? 20 : 0); x < 320; x += 40) d += '<path d="M' + x + ' ' + (y - 20) + ' L' + (x + 20) + ' ' + y + ' L' + x + ' ' + (y + 20) + ' L' + (x - 20) + ' ' + y + 'Z"/>';
    o += '<g fill="' + col[0] + '" opacity="0.2">' + d + '</g>';
  }
  return o;
}

// Ficha de cada tema: base (degradé), col (colores de las ilustraciones),
// items (dibujos, los 8 primeros van a las esquinas y bordes), fondo, n
// (cantidad extra en las orillas), cel/celT (fondo/texto de las casillas).
const FI_TEMAS = {
  arcoiris: { base: ['#2e1065', '#1e1b4b', '#4c0519'], col: ['#f472b6', '#facc15', '#34d399', '#60a5fa'], items: ['bola', 'estrella', 'arcoiris', 'bola', 'chispa', 'punto', 'bola', 'chispa'], fondo: 'polvo', n: 14, cel: '#f8fafc', celT: '#1e1b4b' },
  neon: { col: ['#e879f9', '#22d3ee', '#a3e635', '#fbbf24'], items: ['chispa', 'estrella', 'rayo', 'chispa', 'estrella', 'punto'], fondo: 'polvo', n: 16 },
  dorado: { base: ['#451a03', '#78350f', '#1c1917'], col: ['#fcd34d', '#f59e0b', '#fde68a'], items: ['corona', 'rombo', 'abanico', 'chispa', 'rombo', 'estrella'], fondo: 'reticula', n: 12, cel: '#fffbeb', celT: '#78350f' },
  tropical: { base: ['#134e4a', '#166534', '#365314'], col: ['#fb923c', '#f472b6', '#facc15', '#2dd4bf'], items: ['hibisco', 'palmera', 'pina', 'hoja', 'hibisco', 'sol', 'hoja'], fondo: '', n: 14, cel: '#f0fdfa', celT: '#134e4a' },
  fiesta: { base: ['#701a75', '#4c1d95', '#1e293b'], col: ['#f472b6', '#facc15', '#22d3ee', '#a3e635'], items: ['globo', 'gorrofiesta', 'serpentina', 'papel', 'estrella', 'globo', 'punto'], n: 18, cel: '#fdf4ff', celT: '#581c87' },
  pastel: { base: ['#f9a8d4', '#c4b5fd', '#93c5fd'], col: ['#ec4899', '#8b5cf6', '#3b82f6', '#f59e0b'], items: ['mariposa', 'nube', 'corazon', 'mariposa', 'estrella', 'nube', 'punto'], n: 12, cel: '#ffffff', celT: '#831843' },
  real: { base: ['#3b0764', '#1e1b4b', '#4c1d95'], col: ['#fbbf24', '#a78bfa', '#f59e0b'], items: ['corona', 'flordelis', 'rombo', 'corona', 'chispa', 'flordelis'], fondo: 'reticula', n: 12, cel: '#faf5ff', celT: '#4c1d95' },
  deportivo: { base: ['#052e16', '#14532d', '#0f172a'], col: ['#f8fafc', '#22c55e', '#facc15', '#3b82f6'], items: ['balon', 'copaTrofeo', 'estrella', 'balon', 'punto', 'estrella'], fondo: 'campo', n: 8, cel: '#f8fafc', celT: '#0f172a' },
  navideno: { base: ['#7f1d1d', '#14532d', '#450a0a'], col: ['#fbbf24', '#dc2626', '#f8fafc', '#16a34a'], items: ['pino', 'regalo', 'campana', 'acebo', 'baston', 'bolanavidad', 'copo', 'pino'], fondo: 'nieve', n: 12, cel: '#fef2f2', celT: '#7f1d1d' },
  halloween: { base: ['#1c1917', '#3b0764', '#0f0620'], col: ['#f97316', '#a855f7', '#84cc16', '#fde047'], items: ['calabaza', 'murcielago', 'luna', 'fantasma', 'telarana', 'murcielago', 'estrella', 'calabaza'], fondo: 'polvo', n: 12, cel: '#1c1917', celT: '#fed7aa' },
  'gen-neon-nocturno': { base: ['#1e1b4b', '#581c87', '#0c4a6e'], col: ['#f472b6', '#c084fc', '#38bdf8', '#34d399'], items: ['chispa', 'estrella', 'chispa', 'punto', 'estrella'], fondo: 'polvo', n: 16, cel: '#faf5ff', celT: '#1a1a2e' },
  'gen-carnaval': { base: ['#7f1d1d', '#c2410c', '#581c87'], col: ['#facc15', '#22d3ee', '#a3e635', '#f472b6'], items: ['mascara', 'globo', 'serpentina', 'pluma', 'estrella', 'papel', 'globo'], n: 16, cel: '#fffbeb', celT: '#7f1d1d' },
  'gen-elegante-oro': { base: ['#1c1917', '#422006', '#0c0a09'], col: ['#d4af37', '#e5c76b', '#f5e6a8'], items: ['abanico', 'rombo', 'estrella', 'chispa', 'rombo'], fondo: 'reticula', n: 10, cel: '#fffbeb', celT: '#292524' },
  'gen-pastel-fiesta': { base: ['#fbcfe8', '#ddd6fe', '#bae6fd'], col: ['#ec4899', '#8b5cf6', '#0ea5e9', '#f59e0b'], items: ['globo', 'gorrofiesta', 'serpentina', 'papel', 'estrella', 'punto', 'globo'], n: 16, cel: '#ffffff', celT: '#6b21a8' },
  'gen-navidad-clasica': { base: ['#14532d', '#7f1d1d', '#052e16'], col: ['#dc2626', '#fbbf24', '#f8fafc', '#16a34a'], items: ['pino', 'campana', 'regalo', 'acebo', 'bolanavidad', 'baston', 'copo', 'pino'], fondo: 'nieve', n: 12, cel: '#fffbeb', celT: '#7f1d1d' },
  'gen-halloween': { base: ['#0a0a0a', '#3b0764', '#7c2d12'], col: ['#f97316', '#a855f7', '#84cc16'], items: ['calabaza', 'fantasma', 'murcielago', 'telarana', 'luna', 'calabaza', 'estrella', 'murcielago'], fondo: 'polvo', n: 12, cel: '#292524', celT: '#fed7aa' },
  'gen-ano-nuevo': { base: ['#0c0a09', '#1c1917', '#422006'], col: ['#d4af37', '#f0d878', '#f8fafc', '#f472b6'], items: ['fuego', 'copa', 'estrella', 'fuego', 'chispa', 'copa', 'fuego'], fondo: 'polvo', n: 12, cel: '#fffbeb', celT: '#292524' },
  'gen-san-valentin': { base: ['#831843', '#be185d', '#4c0519'], col: ['#f472b6', '#fda4af', '#fecdd3', '#fb7185'], items: ['corazon', 'rosa', 'corazon', 'corazon', 'chispa', 'rosa', 'corazon'], n: 16, cel: '#fff1f2', celT: '#9f1239' },
  'gen-pascua': { base: ['#a7f3d0', '#fde68a', '#fbcfe8'], col: ['#f472b6', '#60a5fa', '#facc15', '#a78bfa'], items: ['huevo', 'conejo', 'tulipan', 'huevo', 'margarita', 'hoja', 'huevo'], n: 14, cel: '#ffffff', celT: '#14532d' },
  'gen-dia-madre': { base: ['#9d174d', '#db2777', '#f472b6'], col: ['#fbcfe8', '#fde68a', '#ffffff', '#f9a8d4'], items: ['rosa', 'mariposa', 'tulipan', 'corazon', 'margarita', 'hoja', 'rosa'], n: 14, cel: '#fff1f2', celT: '#831843' },
  'gen-dia-padre': { base: ['#1e3a8a', '#1e40af', '#0f172a'], col: ['#60a5fa', '#f8fafc', '#94a3b8', '#fbbf24'], items: ['corbata', 'bigote', 'copaTrofeo', 'estrella', 'corbata', 'punto', 'bigote'], fondo: 'bandas', n: 10, cel: '#eff6ff', celT: '#1e3a8a' },
  'gen-patriotico': { base: ['#1e3a8a', '#7f1d1d', '#0f172a'], col: ['#f8fafc', '#ef4444', '#60a5fa'], items: ['estrella', 'estrella', 'punto', 'estrella'], fondo: 'bandas', n: 12, cel: '#ffffff', celT: '#1e3a8a' },
  'gen-verano': { base: ['#0c4a6e', '#0ea5e9', '#fde68a'], col: ['#fde047', '#fb923c', '#f472b6', '#ffffff'], items: ['sol', 'helado', 'sombrilla', 'estrellamar', 'concha', 'pez', 'sol'], fondo: 'mar', n: 10, cel: '#f0f9ff', celT: '#0c4a6e' },
  'gen-otono': { base: ['#7c2d12', '#b45309', '#431407'], col: ['#ea580c', '#f59e0b', '#dc2626', '#fbbf24'], items: ['arce', 'hoja', 'bellota', 'calabaza', 'hongo', 'arce', 'hoja'], n: 14, cel: '#fffbeb', celT: '#7c2d12' },
  'gen-invierno': { base: ['#0c4a6e', '#1e3a8a', '#075985'], col: ['#e0f2fe', '#ffffff', '#7dd3fc', '#bae6fd'], items: ['copo', 'munecodenieve', 'pino', 'copo', 'copo', 'punto', 'munecodenieve'], fondo: 'nieve', n: 12, cel: '#f0f9ff', celT: '#0c4a6e' },
  'gen-primavera': { base: ['#166534', '#65a30d', '#bef264'], col: ['#f9a8d4', '#fde047', '#c4b5fd', '#fdba74'], items: ['flor', 'mariposa', 'tulipan', 'margarita', 'hoja', 'flor', 'mariposa'], n: 14, cel: '#f7fee7', celT: '#365314' },
  'gen-espacio': { base: ['#020617', '#1e1b4b', '#312e81'], col: ['#a78bfa', '#f472b6', '#fde047', '#38bdf8'], items: ['planeta', 'cohete', 'luna', 'estrella', 'ovni', 'chispa', 'planeta', 'estrella'], fondo: 'polvo', n: 12, cel: '#eef2ff', celT: '#1e1b4b' },
  'gen-dinosaurios': { base: ['#14532d', '#365314', '#78350f'], col: ['#84cc16', '#fde68a', '#fb923c', '#a3e635'], items: ['huelladino', 'helecho', 'huevodino', 'hueso', 'helecho', 'huelladino', 'huevodino'], n: 12, cel: '#f7fee7', celT: '#365314' },
  'gen-safari': { base: ['#78350f', '#b45309', '#365314'], col: ['#fbbf24', '#84cc16', '#fb923c', '#fef3c7'], items: ['huella', 'hoja', 'sol', 'huella', 'palmera', 'huella', 'hoja'], fondo: 'dunas', n: 10, cel: '#fffbeb', celT: '#78350f' },
  'gen-piratas': { base: ['#0c4a6e', '#0f172a', '#78350f'], col: ['#fbbf24', '#f8fafc', '#94a3b8', '#dc2626'], items: ['craneo', 'ancla', 'barco', 'moneda', 'craneo', 'punto', 'moneda'], fondo: 'mar', n: 10, cel: '#fef3c7', celT: '#451a03' },
  'gen-unicornios': { base: ['#f9a8d4', '#c4b5fd', '#93c5fd'], col: ['#ec4899', '#8b5cf6', '#facc15', '#22d3ee'], items: ['cuerno', 'arcoiris', 'nube', 'corazon', 'estrella', 'cuerno', 'nube'], n: 12, cel: '#ffffff', celT: '#6b21a8' },
  'gen-circo': { base: ['#7f1d1d', '#dc2626', '#1e3a8a'], col: ['#facc15', '#f8fafc', '#ef4444', '#60a5fa'], items: ['carpa', 'globo', 'estrella', 'payaso', 'papel', 'gorropayaso', 'globo'], fondo: 'bandas', n: 12, cel: '#fffbeb', celT: '#7f1d1d' },
  'gen-superheroes': { base: ['#1e3a8a', '#b91c1c', '#0f172a'], col: ['#facc15', '#f8fafc', '#ef4444', '#60a5fa'], items: ['pop', 'rayo', 'estrella', 'pop', 'rayo', 'punto', 'estrella'], fondo: 'bandas', n: 10, cel: '#fef9c3', celT: '#1e3a8a' },
  'gen-arcade': { base: ['#0f0f23', '#312e81', '#4a044e'], col: ['#22d3ee', '#f472b6', '#a3e635', '#facc15'], items: ['pixel', 'joystick', 'pixel', 'chispa', 'pixel', 'punto', 'joystick'], fondo: 'reticula', n: 14, cel: '#111827', celT: '#22d3ee' },
  'gen-futbol': { base: ['#14532d', '#166534', '#052e16'], col: ['#f8fafc', '#facc15', '#22c55e'], items: ['balon', 'copaTrofeo', 'estrella', 'balon', 'punto', 'estrella'], fondo: 'campo', n: 8, cel: '#f0fdf4', celT: '#14532d' },
  'gen-payasos': { base: ['#b91c1c', '#ea580c', '#6d28d9'], col: ['#fde047', '#38bdf8', '#f472b6', '#a3e635'], items: ['payaso', 'gorropayaso', 'globo', 'papel', 'serpentina', 'payaso', 'globo'], n: 14, cel: '#fffbeb', celT: '#7f1d1d' },
  'gen-dulces': { base: ['#fbcfe8', '#e9d5ff', '#bae6fd'], col: ['#ec4899', '#8b5cf6', '#06b6d4', '#f59e0b'], items: ['caramelo', 'piruleta', 'cupcake', 'caramelo', 'punto', 'piruleta', 'cupcake'], n: 12, cel: '#ffffff', celT: '#9d174d' },
  'gen-robots': { base: ['#0f172a', '#334155', '#164e63'], col: ['#22d3ee', '#94a3b8', '#fbbf24', '#a3e635'], items: ['robot', 'engranaje', 'chip', 'engranaje', 'rayo', 'pixel', 'robot'], fondo: 'reticula', n: 10, cel: '#f1f5f9', celT: '#0f172a' },
  'gen-casino': { base: ['#052e16', '#14532d', '#450a0a'], col: ['#d4af37', '#dc2626', '#f8fafc', '#0f172a'], items: ['ficha', 'pica', 'dado', 'corazon', 'trebol', 'ficha', 'diamante', 'pica'], n: 12, cel: '#fefce8', celT: '#052e16' },
  'gen-gala-plateada': { base: ['#27272a', '#52525b', '#18181b'], col: ['#e4e4e7', '#a1a1aa', '#f8fafc'], items: ['copa', 'estrella', 'chispa', 'perla', 'chispa', 'copa'], fondo: 'polvo', n: 12, cel: '#fafafa', celT: '#27272a' },
  'gen-art-deco': { base: ['#0c0a09', '#1c1917', '#292524'], col: ['#d4af37', '#f5d78e', '#b8860b'], items: ['abanico', 'rombo', 'abanico', 'chispa', 'rombo'], fondo: 'reticula', n: 10, cel: '#fffbeb', celT: '#1c1917' },
  'gen-vintage': { base: ['#78350f', '#92400e', '#451a03'], col: ['#fde68a', '#d6a55a', '#fef3c7'], items: ['flordelis', 'rombo', 'rosa', 'flordelis', 'chispa', 'rombo'], fondo: 'reticula', n: 10, cel: '#fef3c7', celT: '#451a03' },
  'gen-minimalista': { base: ['#18181b', '#27272a', '#3f3f46'], col: ['#fafafa', '#a1a1aa', '#71717a'], items: ['aro', 'cruz', 'aro', 'cruz', 'punto'], fondo: 'reticula', n: 10, cel: '#fafafa', celT: '#18181b' },
  'gen-champagne': { base: ['#422006', '#78350f', '#1c1917'], col: ['#f5d78e', '#d4af37', '#fef3c7'], items: ['copa', 'burbuja', 'estrella', 'copa', 'burbuja', 'chispa', 'burbuja'], fondo: 'polvo', n: 12, cel: '#fffbeb', celT: '#422006' },
  'gen-esmeralda': { base: ['#064e3b', '#059669', '#022c22'], col: ['#6ee7b7', '#a7f3d0', '#34d399', '#fde68a'], items: ['gema', 'chispa', 'gema', 'punto', 'gema', 'chispa'], fondo: 'polvo', n: 12, cel: '#ecfdf5', celT: '#064e3b' },
  'gen-zafiro': { base: ['#1e3a8a', '#1d4ed8', '#0f172a'], col: ['#93c5fd', '#bfdbfe', '#60a5fa', '#f8fafc'], items: ['gema', 'chispa', 'gema', 'estrella', 'gema', 'chispa'], fondo: 'polvo', n: 12, cel: '#eff6ff', celT: '#1e3a8a' },
  'gen-tropical': { base: ['#0f766e', '#f59e0b', '#be185d'], col: ['#fb7185', '#fde047', '#4ade80', '#fb923c'], items: ['hibisco', 'palmera', 'pina', 'hoja', 'hibisco', 'sol', 'hoja'], n: 14, cel: '#fffbeb', celT: '#134e4a' },
  'gen-playa': { base: ['#0e7490', '#22d3ee', '#fde68a'], col: ['#fb923c', '#f472b6', '#ffffff', '#facc15'], items: ['sombrilla', 'estrellamar', 'concha', 'palmera', 'concha', 'burbuja', 'estrellamar'], fondo: 'mar', n: 10, cel: '#f0fdfa', celT: '#155e75' },
  'gen-bosque': { base: ['#052e16', '#166534', '#14532d'], col: ['#f87171', '#fde68a', '#86efac', '#fbbf24'], items: ['hongo', 'pino', 'hoja', 'luciernaga', 'hongo', 'hoja', 'luciernaga', 'pino'], fondo: 'polvo', n: 12, cel: '#f0fdf4', celT: '#14532d' },
  'gen-jardin': { base: ['#86198f', '#be185d', '#166534'], col: ['#f9a8d4', '#fde047', '#c4b5fd', '#fdba74'], items: ['rosa', 'tulipan', 'mariposa', 'margarita', 'hoja', 'flor', 'rosa'], n: 14, cel: '#fdf4ff', celT: '#701a75' },
  'gen-oceano': { base: ['#082f49', '#0e7490', '#164e63'], col: ['#67e8f9', '#f9a8d4', '#fde68a', '#ffffff'], items: ['pez', 'estrellamar', 'burbuja', 'concha', 'pez', 'burbuja', 'ola'], fondo: 'mar', n: 12, cel: '#ecfeff', celT: '#164e63' },
  'gen-desierto': { base: ['#7c2d12', '#c2410c', '#fbbf24'], col: ['#fde68a', '#16a34a', '#f97316', '#fef3c7'], items: ['cactus', 'sol', 'cactus', 'huella', 'chispa', 'cactus'], fondo: 'dunas', n: 8, cel: '#fffbeb', celT: '#7c2d12' },
  'gen-montana': { base: ['#0c4a6e', '#0369a1', '#94a3b8'], col: ['#f8fafc', '#e0f2fe', '#7dd3fc'], items: ['montana', 'pino', 'copo', 'montana', 'copo', 'pino'], fondo: 'nieve', n: 10, cel: '#f0f9ff', celT: '#0c4a6e' },
  'gen-arcoiris': { base: ['#fde68a', '#fbcfe8', '#bae6fd'], col: ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6'], items: ['arcoiris', 'nube', 'arcoiris', 'estrella', 'nube', 'punto', 'arcoiris'], n: 10, cel: '#ffffff', celT: '#7c2d12' },
  'gen-atardecer': { base: ['#4c1d95', '#db2777', '#f97316'], col: ['#fde68a', '#fdba74', '#ffffff'], items: ['palmera', 'estrella', 'chispa', 'palmera', 'estrella', 'chispa'], fondo: 'sol', n: 8, cel: '#fff7ed', celT: '#7c2d12' },
  'gen-azul-mono': { base: ['#1e3a8a', '#2563eb', '#172554'], col: ['#93c5fd', '#bfdbfe', '#dbeafe', '#60a5fa'], items: ['gota', 'burbuja', 'ola', 'gota', 'estrella', 'burbuja'], fondo: 'mar', n: 12, cel: '#eff6ff', celT: '#1e3a8a' },
  'gen-rosa-mono': { base: ['#831843', '#db2777', '#500724'], col: ['#fbcfe8', '#f9a8d4', '#fce7f3', '#fda4af'], items: ['corazon', 'rosa', 'perla', 'corazon', 'chispa', 'perla', 'rosa'], n: 14, cel: '#fdf2f8', celT: '#831843' },
  'gen-blanco-dorado': { base: ['#fffbeb', '#fef3c7', '#fde68a'], col: ['#b8860b', '#d4af37', '#a16207'], items: ['estrella', 'chispa', 'rombo', 'estrella', 'abanico', 'chispa'], n: 12, cel: '#ffffff', celT: '#713f12' },
  'gen-lavanda': { base: ['#4c1d95', '#7c3aed', '#3b0764'], col: ['#ddd6fe', '#c4b5fd', '#e9d5ff', '#a78bfa'], items: ['lavanda', 'mariposa', 'flor', 'lavanda', 'chispa', 'hoja', 'lavanda'], n: 12, cel: '#f5f3ff', celT: '#4c1d95' },
  'gen-menta': { base: ['#115e59', '#14b8a6', '#064e3b'], col: ['#a7f3d0', '#99f6e4', '#ccfbf1', '#5eead4'], items: ['hoja', 'hoja', 'burbuja', 'hoja', 'punto', 'burbuja', 'hoja'], n: 14, cel: '#f0fdfa', celT: '#134e4a' },
  'gen-fiesta-mexicana': { base: ['#166534', '#b91c1c', '#a16207'], col: ['#facc15', '#f472b6', '#22d3ee', '#fb923c'], items: ['sombrero', 'cactus', 'roseta', 'papelpicado', 'roseta', 'papelpicado', 'cactus'], n: 12, cel: '#fffbeb', celT: '#7f1d1d' },
  'gen-oktoberfest': { base: ['#1e3a8a', '#1d4ed8', '#0f172a'], col: ['#f8fafc', '#facc15', '#93c5fd'], items: ['jarra', 'pretzel', 'hoja', 'jarra', 'rombo', 'pretzel'], fondo: 'rombos', n: 8, cel: '#eff6ff', celT: '#1e3a8a' },
  'gen-hawaiana': { base: ['#0f766e', '#f97316', '#be185d'], col: ['#f472b6', '#fde047', '#fb923c', '#4ade80'], items: ['hibisco', 'palmera', 'pina', 'sol', 'hibisco', 'hoja', 'pina'], n: 12, cel: '#fff7ed', celT: '#9a3412' },
  'gen-mardi-gras': { base: ['#581c87', '#166534', '#78350f'], col: ['#facc15', '#a855f7', '#22c55e'], items: ['mascara', 'flordelis', 'estrella', 'mascara', 'perla', 'serpentina', 'flordelis'], n: 12, cel: '#faf5ff', celT: '#581c87' },
  'gen-carnaval-brasil': { base: ['#166534', '#15803d', '#a16207'], col: ['#facc15', '#3b82f6', '#f472b6', '#22d3ee'], items: ['pluma', 'estrella', 'pluma', 'serpentina', 'sol', 'punto', 'pluma'], n: 12, cel: '#f7fee7', celT: '#14532d' },
  'gen-cumpleanos': { base: ['#be185d', '#ea580c', '#7c3aed'], col: ['#fde047', '#38bdf8', '#a3e635', '#f9a8d4'], items: ['pastel', 'globo', 'gorrofiesta', 'regalo', 'globo', 'papel', 'pastel'], n: 14, cel: '#fffbeb', celT: '#831843' },
  'gen-baby-shower-celeste': { base: ['#bfdbfe', '#93c5fd', '#dbeafe'], col: ['#3b82f6', '#f8fafc', '#fde68a', '#93c5fd'], items: ['osito', 'nube', 'chupon', 'estrella', 'luna', 'nube', 'osito'], n: 12, cel: '#ffffff', celT: '#1e3a8a' },
  'gen-baby-shower-rosa': { base: ['#fbcfe8', '#f9a8d4', '#fce7f3'], col: ['#ec4899', '#f8fafc', '#fde68a', '#f9a8d4'], items: ['osito', 'nube', 'lazo', 'estrella', 'luna', 'corazon', 'osito'], n: 12, cel: '#ffffff', celT: '#831843' },
  'gen-boda': { base: ['#fffbeb', '#fef3c7', '#fce7f3'], col: ['#d4af37', '#f9a8d4', '#ffffff', '#b8860b'], items: ['anillos', 'rosa', 'corazon', 'campana', 'rosa', 'chispa', 'corazon'], n: 12, cel: '#ffffff', celT: '#713f12' },
  'gen-regreso-clases': { base: ['#14532d', '#166534', '#1e3a8a'], col: ['#fde047', '#f8fafc', '#ef4444', '#60a5fa'], items: ['manzana', 'lapiz', 'libro', 'estrella', 'lapiz', 'manzana', 'libro'], n: 10, cel: '#fefce8', celT: '#14532d' },
  'gen-graduacion': { base: ['#1e3a8a', '#0f172a', '#78350f'], col: ['#fbbf24', '#f8fafc', '#d4af37'], items: ['birrete', 'estrella', 'libro', 'birrete', 'chispa', 'estrella'], n: 10, cel: '#eff6ff', celT: '#1e3a8a' },
  'gen-ojo-turco': { base: ['#1e3a8a', '#0e7490', '#0f172a'], col: ['#38bdf8', '#f8fafc', '#1d4ed8', '#fbbf24'], items: ['nazar', 'roseta', 'nazar', 'chispa', 'nazar', 'punto', 'roseta'], n: 10, cel: '#eff6ff', celT: '#1e3a8a' },
};

// Ítems que faltaban (definidos acá por orden de lectura de FI_TEMAS).
FI_ITEMS.sombrero = (c, c2, st) => fiE(0, 12, 29, 8, c, st) + fiP('M-13 12 C-13 -18 13 -18 13 12Z', c, st, 1.4) + fiR(-13, 4, 26, 5, c2, st, 1) + fiC(0, -14, 3, c2);
FI_ITEMS.papelpicado = (c, c2, st) => fiP('M-21 -15 L21 -15 L21 13 L14 20 L7 13 L0 20 L-7 13 L-14 20 L-21 13Z', c, st, 1.3) + fiC(-11, -4, 3.2, '#fff') + fiC(0, -4, 3.2, '#fff') + fiC(11, -4, 3.2, '#fff') + fiL('M-24 -15 L24 -15', c2, 2.4);
FI_ITEMS.jarra = (c, c2, st) => fiL('M13 -6 C27 -6 27 15 13 15', '#92400e', 4.2) + fiR(-13, -14, 26, 36, '#fbbf24', '#92400e', 3) + fiP('M-15 -14 C-16 -27 -6 -23 0 -26 C6 -23 16 -27 15 -14Z', '#ffffff', '#cbd5e1', 1.2) + fiL('M-6 -6 L-6 16 M0 -6 L0 16 M6 -6 L6 16', '#f59e0b', 1.2);
FI_ITEMS.pretzel = (c, c2, st) => fiL('M-14 13 C-26 -8 -10 -22 0 -7 C10 -22 26 -8 14 13 C6 23 -6 23 -14 13Z', '#b45309', 6.5) + fiL('M-14 13 L14 -1 M14 13 L-14 -1', '#b45309', 5) + fiC(-6, -14, 1, '#fef3c7') + fiC(7, -12, 1, '#fef3c7') + fiC(0, 18, 1, '#fef3c7');

function fiPaleta(t, spec) {
  if (spec && spec.col) return spec.col;
  const vistos = new Set();
  const base = [t.bordeColor].concat(t.headerColores).filter((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c));
  const paleta = [];
  base.forEach((c) => { const k = c.toLowerCase(); if (!vistos.has(k)) { vistos.add(k); paleta.push(c); } });
  return paleta.slice(0, 4);
}

function fiUri(id, t, spec) {
  const r = fiRng(fiHash(id));
  const col = fiPaleta(t, spec);
  const items = (spec && spec.items) || ['bola', 'punto', 'estrella', 'chispa'];
  const base = fondoCartonReal(t);
  const primera = (base.match(/#[0-9a-f]{6}/i) || ['#1e293b'])[0];
  const [br, bg, bb] = hexToRgb(primera);
  const claro = (0.299 * br + 0.587 * bg + 0.114 * bb) > 150;
  let out = '<defs><radialGradient id="v" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="#ffffff" stop-opacity="' + (claro ? '0.38' : '0.16') + '"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>';
  out += '<rect width="300" height="420" fill="url(#v)"/>';
  if (spec && spec.fondo) out += fiFondo(spec.fondo, col, r);
  fiPosiciones(r, (spec && spec.n) || 12).forEach((p, i) => {
    const fn = FI_ITEMS[items[i % items.length]] || FI_ITEMS.punto;
    let c = col[i % col.length];
    if (claro) c = mezclarColor(c, '#000000', 0.1);
    const c2 = col[(i + 1) % col.length];
    out += '<g transform="translate(' + fiN(p.x) + ' ' + fiN(p.y) + ') rotate(' + fiN(fn === FI_ITEMS.telarana || fn === FI_ITEMS.copaTrofeo || fn === FI_ITEMS.cohete ? p.rot % 50 - 25 : p.rot) + ') scale(' + fiN(p.s) + ')">' + fn(c, c2, fiTrazo(c)) + '</g>';
  });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 420" preserveAspectRatio="xMidYMid slice">' + out + '</svg>';
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

function aplicarFondosIlustrados() {
  Object.keys(CARD_THEMES).forEach((id) => {
    const t = CARD_THEMES[id];
    if (t.plano || t.cartonImagen) return;
    const spec = FI_TEMAS[id];
    if (spec && spec.base) t.cartonFondo = spec.base;
    if (spec && spec.celT) t.numeroTexto = spec.celT;
    const celda = spec && spec.cel ? spec.cel : t.numeroFondo;
    // Casillas translúcidas: dejan ver la ilustración entre los números.
    if (typeof celda === 'string' && /^#[0-9a-f]{6}$/i.test(celda)) {
      const [r, g, b] = hexToRgb(celda);
      t.numeroFondo = 'rgba(' + r + ', ' + g + ', ' + b + ', 0.86)';
    }
    let cache = null;
    Object.defineProperty(t, 'cartonImagen', {
      enumerable: true,
      configurable: true,
      get() { if (!cache) cache = fiUri(id, t, spec); return cache; },
    });
  });
}
aplicarFondosIlustrados();
// <<< FONDOS_ILUSTRADOS

// Achica la foto/captura del comprobante en el propio celular antes de subirla. Las capturas de los teléfonos
// nuevos pesan 2-5 MB y con datos móviles lentos la conexión se corta antes de terminar de subirla (el servidor
// web responde 408 y en el celular sale "Failed to fetch"). Queda en JPG de máximo 1280 px de lado (el texto sigue
// legible) y pesa ~100-300 KB. Funciona también con fotos HEIC del iPhone y cuando el celular no informa el tipo.
// PDF o cualquier archivo que el navegador no pueda abrir se manda tal cual.
async function reducirImagen(file) {
  try {
    const esImagen = file && (/^image\//i.test(file.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || ''));
    if (!esImagen || file.size <= 250 * 1024) return file;
    const url = URL.createObjectURL(file);
    let img;
    try {
      img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
    } finally { URL.revokeObjectURL(url); }
    const LADO = 1280;
    const escala = Math.min(1, LADO / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * escala));
    const h = Math.max(1, Math.round(img.naturalHeight * escala));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    // Si aún pesa más de ~300 KB se baja la calidad: con señal mala cada KB cuenta.
    let blob = null;
    for (const calidad of [0.74, 0.64, 0.54, 0.44]) {
      blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', calidad));
      if (!blob || blob.size <= 300 * 1024) break;
    }
    if (!blob || blob.size >= file.size) return file;
    const nombre = (file.name || 'comprobante').replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], nombre, { type: 'image/jpeg' });
  } catch (e) {
    return file;
  }
}

// Sube el comprobante achicado y, si la conexión se corta o va lenta (sin respuesta, 408, 502, 503, 504),
// reintenta solo hasta 3 veces avisando con `avisar(texto)`. Los errores reales (venció, ya verificado...) no se reintentan.
async function subirComprobante(ruta, archivo, campos = {}, avisar = () => {}, opcionesFetch = {}) {
  const listo = await reducirImagen(archivo);
  let ultimo;
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const fd = new FormData();
      Object.keys(campos).forEach((k) => fd.append(k, campos[k]));
      fd.append('comprobante', listo);
      return await apiFetch(ruta, { method: 'POST', body: fd, ...opcionesFetch });
    } catch (e) {
      ultimo = e;
      const transitorio = !e.status || [408, 502, 503, 504].includes(e.status);
      if (!transitorio || intento === 3) break;
      avisar('⏳ Tu conexión está lenta, reintentando el envío (' + intento + '/3)…');
      await new Promise((r) => setTimeout(r, 1500 * intento));
    }
  }
  // Deja constancia (Registro de Actividad del admin) de por qué falló, para poder ayudar a esa persona.
  if (/^\/ventas\/\d+\/comprobante$/.test(ruta)) {
    apiFetch(ruta.replace(/comprobante$/, 'falla-comprobante'), { method: 'POST', body: JSON.stringify({ motivo: (ultimo && ultimo.message) + (ultimo && ultimo.status ? ' [' + ultimo.status + ']' : '') + ' · archivo ' + (archivo ? Math.round(archivo.size / 1024) + ' KB ' + (archivo.type || 'sin tipo') : '?') }) }).catch(() => {});
  }
  if (ultimo && (!ultimo.status || [408, 502, 503, 504].includes(ultimo.status))) {
    ultimo.message = 'No se pudo enviar el comprobante: tu conexión se cortó o es muy lenta. Conéctate a WiFi o busca mejor señal y vuelve a tocar "Enviar". Si sigue fallando, envía una captura de pantalla del pago en vez de la foto.';
  }
  throw ultimo;
}


// ---------------------------------------------------------------------------
// API helper
// ---------------------------------------------------------------------------
async function apiFetch(path, opts = {}) {
  const token = localStorage.getItem('bingo_token');
  const headers = opts.headers || {};
  const isForm = opts.body instanceof FormData;
  if (!isForm) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(API_BASE + path, { ...opts, headers });
  let data = {};
  try { data = await res.json(); } catch (e) {}
  if (!res.ok) {
    // El status queda enganchado al error (no solo el mensaje) para que
    // quien lo atrape pueda distinguir un 404 real (el recurso ya no existe)
    // de una falla transitoria de red — celular que se bloquea, cambia de
    // red o vuelve de segundo plano, donde el fetch puede fallar sin que
    // eso signifique que el sorteo/cartón dejó de existir.
    const err = new Error(data.error || ('Error ' + res.status));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Junta varios avisos seguidos (una bolilla marca cartones y avisa a todos) en UNA sola recarga, en vez de volver a pedir lo mismo cada vez.
function conPausa(fn, ms = 1500) {
  let t = null;
  const f = (...a) => { if (t) return; t = setTimeout(() => { t = null; fn(...a); }, ms); };
  f.cancel = () => { clearTimeout(t); t = null; };
  return f;
}

function money(n) {
  return 'Bs ' + Number(n || 0).toFixed(2);
}

// Liberar cartas (admin). Si alguna ya está PAGADA el servidor no la suelta sin confirmación: se muestra de quién es
// cada una y solo si el admin acepta se repite con confirmarPagadas.
async function liberarCartasApi(cuerpo) {
  try {
    return await apiFetch('/cartones/liberar', { method: 'PUT', body: JSON.stringify(cuerpo) });
  } catch (e) {
    if (e.status === 409 && e.data && Array.isArray(e.data.pagadas)) {
      const lista = e.data.pagadas.map((p) => `• Carta ${p.carta} — ${p.jugador}`).join('\n');
      if (!confirm(`⚠️ Estas cartas ya están PAGADAS:\n\n${lista}\n\nSi las liberas, otra persona podrá comprarlas y ${e.data.pagadas.length > 1 ? 'sus dueños las perderán' : 'su dueño la perderá'}.\n\n¿Liberarlas de todos modos?`)) {
        const cancelado = new Error('Cancelado: no se liberó ninguna carta.');
        cancelado.cancelado = true;
        throw cancelado;
      }
      return apiFetch('/cartones/liberar', { method: 'PUT', body: JSON.stringify({ ...cuerpo, confirmarPagadas: true }) });
    }
    throw e;
  }
}

// Arpegio corto vía Web Audio API (sin archivos de audio) para avisar que un
// cartón entró en "cerca de ganar" — tres notas ascendentes, más festivo que
// un pitido plano.
function reproducirBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    [660, 880, 1100].forEach((freq, i) => {
      const t0 = ctx.currentTime + i * 0.12;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  } catch (e) { /* Web Audio no disponible, no es crítico */ }
}

// ---------------------------------------------------------------------------
// Motor de sonido configurable: aviso "cerca de ganar", fanfarria de BINGO y
// música de tensión (ver Configuración -> Sonido). Los presets se sintetizan
// con Web Audio (mismo enfoque que reproducirBeep, sin archivos externos);
// el admin puede reemplazar cualquiera por un archivo propio, guardado en
// R2 y reproducido con un <audio> normal. El aviso de "reclamo pendiente"
// del panel admin sigue usando reproducirBeep() directo, sin pasar por acá
// — no es configurable a propósito.
// ---------------------------------------------------------------------------
let audioCtxSingleton = null;
function getAudioCtx() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtxSingleton) audioCtxSingleton = new AudioCtx();
  if (audioCtxSingleton.state === 'suspended') audioCtxSingleton.resume().catch(() => {});
  return audioCtxSingleton;
}

// `destino` es opcional (default ctx.destination) — la música de tensión lo
// usa para enrutar todo a un GainNode maestro y así poder controlar su
// volumen (ver iniciarSonidoMusica); alerta/fanfarria no lo pasan nunca.
function tono(ctx, t0, freq, dur, { type = 'sine', peak = 0.3, destino } = {}) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.001, t0);
  gain.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.02, dur / 4));
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain);
  gain.connect(destino || ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// Ruido blanco filtrado, corto — sirve tanto para el "golpe" de un tambor
// como para el pulso tipo latido de la música de suspenso.
function ruidoCorto(ctx, t0, dur, { peak = 0.4, freq = 1200, destino } = {}) {
  const bufferSize = Math.max(1, Math.ceil(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const filtro = ctx.createBiquadFilter();
  filtro.type = 'bandpass';
  filtro.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(peak, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  noise.connect(filtro);
  filtro.connect(gain);
  gain.connect(destino || ctx.destination);
  noise.start(t0);
  noise.stop(t0 + dur + 0.02);
}

const SOUND_PRESETS = {
  alerta: {
    // Reusa el beep original tal cual (mismo sonido de siempre por default).
    arpegio: () => reproducirBeep(),
    campana: (ctx) => {
      const t0 = ctx.currentTime;
      tono(ctx, t0, 1046.5, 1.1, { type: 'sine', peak: 0.25 });
      tono(ctx, t0, 1568, 1.0, { type: 'sine', peak: 0.1 });
    },
    tambor: (ctx) => {
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, t0);
      osc.frequency.exponentialRampToValueAtTime(40, t0 + 0.15);
      gain.gain.setValueAtTime(0.5, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.2);
      ruidoCorto(ctx, t0, 0.08, { peak: 0.3, freq: 1800 });
    },
    arcade: (ctx) => {
      const t0 = ctx.currentTime;
      tono(ctx, t0, 440, 0.09, { type: 'square', peak: 0.2 });
      tono(ctx, t0 + 0.1, 660, 0.12, { type: 'square', peak: 0.2 });
    },
    xilofono: (ctx) => {
      const t0 = ctx.currentTime;
      tono(ctx, t0, 1760, 0.35, { type: 'triangle', peak: 0.28 });
      tono(ctx, t0 + 0.08, 2093, 0.3, { type: 'triangle', peak: 0.2 });
    },
    notificacion: (ctx) => {
      const t0 = ctx.currentTime;
      tono(ctx, t0, 988, 0.12, { type: 'sine', peak: 0.28 });
      tono(ctx, t0 + 0.14, 1319, 0.16, { type: 'sine', peak: 0.28 });
    },
    laser: (ctx) => {
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1800, t0);
      osc.frequency.exponentialRampToValueAtTime(200, t0 + 0.25);
      gain.gain.setValueAtTime(0.25, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    },
    burbuja: (ctx) => {
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(300, t0);
      osc.frequency.exponentialRampToValueAtTime(900, t0 + 0.12);
      gain.gain.setValueAtTime(0.3, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.16);
    },
  },
  fanfarria: {
    fanfarria: (ctx) => {
      const t0 = ctx.currentTime;
      const notas = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
      notas.forEach((f, i) => tono(ctx, t0 + i * 0.1, f, 0.25, { type: 'sawtooth', peak: 0.18 }));
      notas.forEach((f) => tono(ctx, t0 + 0.45, f, 0.7, { type: 'sawtooth', peak: 0.12 }));
    },
    campanario: (ctx) => {
      const t0 = ctx.currentTime;
      const notas = [1568, 1318.5, 1046.5, 783.99];
      notas.forEach((f, i) => tono(ctx, t0 + i * 0.14, f, 0.5, { type: 'sine', peak: 0.22 }));
      tono(ctx, t0 + 0.6, 1046.5, 1.0, { type: 'sine', peak: 0.2 });
      tono(ctx, t0 + 0.6, 1568, 1.0, { type: 'sine', peak: 0.12 });
    },
    'arcade-win': (ctx) => {
      const t0 = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tono(ctx, t0 + i * 0.09, f, 0.12, { type: 'square', peak: 0.18 }));
      tono(ctx, t0 + 0.5, 1568, 0.4, { type: 'square', peak: 0.2 });
    },
    sirena: (ctx) => {
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.05);
      osc.frequency.setValueAtTime(600, t0);
      osc.frequency.linearRampToValueAtTime(1200, t0 + 0.3);
      osc.frequency.linearRampToValueAtTime(600, t0 + 0.6);
      osc.frequency.linearRampToValueAtTime(1200, t0 + 0.9);
      gain.gain.setValueAtTime(0.22, t0 + 0.9);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 1.0);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 1.05);
    },
    coro: (ctx) => {
      const t0 = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((f) => tono(ctx, t0, f, 0.9, { type: 'triangle', peak: 0.15 }));
    },
    redoble: (ctx) => {
      const t0 = ctx.currentTime;
      for (let i = 0; i < 10; i++) ruidoCorto(ctx, t0 + i * 0.05, 0.05, { peak: 0.15 + i * 0.01, freq: 200 });
      ruidoCorto(ctx, t0 + 0.55, 0.5, { peak: 0.3, freq: 4000 });
      tono(ctx, t0 + 0.55, 800, 0.5, { type: 'square', peak: 0.15 });
    },
  },
  musica: {
    // Pad grave (dos osciladores levemente desafinados + filtro, más audible
    // en parlantes chicos que un seno puro) con tremolo lento para que
    // "respire", más un latido grave+tic agudo cada ~1s. El diseño anterior
    // era un seno de 55Hz casi inaudible en celular/laptop — se reemplazó
    // por algo con armónicos que sí se escuchan en esos parlantes.
    suspenso: (ctx, destino) => {
      const t0 = ctx.currentTime;
      const filtro = ctx.createBiquadFilter();
      filtro.type = 'lowpass';
      filtro.frequency.value = 600;
      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(0.0001, t0);
      padGain.gain.linearRampToValueAtTime(0.18, t0 + 1.2);
      filtro.connect(padGain);
      padGain.connect(destino || ctx.destination);

      const oscs = [110, 110 * 1.01].map((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.connect(filtro);
        osc.start(t0);
        return osc;
      });

      // Tremolo lento (LFO sobre la ganancia del pad) — le da movimiento,
      // sensación de "algo se acerca", en vez de un tono fijo y plano.
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.3;
      lfoGain.gain.value = 0.08;
      lfo.connect(lfoGain);
      lfoGain.connect(padGain.gain);
      lfo.start(t0);

      let activo = true;
      let timeoutId = null;
      function latido() {
        if (!activo) return;
        const tp = ctx.currentTime;
        const golpe = ctx.createOscillator();
        const golpeGain = ctx.createGain();
        golpe.type = 'sine';
        golpe.frequency.setValueAtTime(150, tp);
        golpe.frequency.exponentialRampToValueAtTime(50, tp + 0.2);
        golpeGain.gain.setValueAtTime(0.35, tp);
        golpeGain.gain.exponentialRampToValueAtTime(0.001, tp + 0.25);
        golpe.connect(golpeGain);
        golpeGain.connect(destino || ctx.destination);
        golpe.start(tp);
        golpe.stop(tp + 0.3);
        ruidoCorto(ctx, tp, 0.05, { peak: 0.2, freq: 2500, destino });
        timeoutId = setTimeout(latido, 1000);
      }
      latido();

      return {
        stop() {
          activo = false;
          clearTimeout(timeoutId);
          const tf = ctx.currentTime;
          padGain.gain.exponentialRampToValueAtTime(0.0001, tf + 0.4);
          oscs.forEach((o) => o.stop(tf + 0.45));
          lfo.stop(tf + 0.45);
        },
      };
    },
    // Ostinato de dos notas cercanas tipo reloj, ritmo fijo (sin acelerar)
    // — onda cuadrada + un tic agudo encima para que se note bien incluso
    // en parlantes chicos (el triángulo original a bajo volumen se
    // escuchaba muy débil).
    tension: (ctx, destino) => {
      let activo = true;
      let timeoutId = null;
      let paso = 0;
      function pulso() {
        if (!activo) return;
        const tp = ctx.currentTime;
        const freq = paso % 2 === 0 ? 220 : 233;
        tono(ctx, tp, freq, 0.22, { type: 'square', peak: 0.3, destino });
        ruidoCorto(ctx, tp, 0.04, { peak: 0.15, freq: 3000, destino });
        paso++;
        timeoutId = setTimeout(pulso, 420);
      }
      pulso();
      return {
        stop() {
          activo = false;
          clearTimeout(timeoutId);
        },
      };
    },
    // Ruido blanco en loop con filtro paso-bajo barrido lento (simula el
    // vaivén de las olas) + un pad grave suave de fondo. Más relajado que
    // "Suspenso"/"Tensión creciente" — pensado para una tensión más sutil.
    oceano: (ctx, destino) => {
      const t0 = ctx.currentTime;
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filtro = ctx.createBiquadFilter();
      filtro.type = 'lowpass';
      filtro.Q.value = 1.2;
      filtro.frequency.value = 600;
      const filtroLfo = ctx.createOscillator();
      const filtroLfoGain = ctx.createGain();
      filtroLfo.frequency.value = 0.15;
      filtroLfoGain.gain.value = 500;
      filtroLfo.connect(filtroLfoGain);
      filtroLfoGain.connect(filtro.frequency);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, t0);
      noiseGain.gain.linearRampToValueAtTime(0.2, t0 + 1.2);
      noise.connect(filtro);
      filtro.connect(noiseGain);
      noiseGain.connect(destino || ctx.destination);

      const pad = ctx.createOscillator();
      const padGain = ctx.createGain();
      pad.type = 'sine';
      pad.frequency.value = 130.81; // C3
      padGain.gain.value = 0.06;
      pad.connect(padGain);
      padGain.connect(destino || ctx.destination);

      noise.start(t0);
      filtroLfo.start(t0);
      pad.start(t0);

      return {
        stop() {
          const tf = ctx.currentTime;
          noiseGain.gain.exponentialRampToValueAtTime(0.0001, tf + 0.5);
          padGain.gain.exponentialRampToValueAtTime(0.0001, tf + 0.5);
          noise.stop(tf + 0.55);
          filtroLfo.stop(tf + 0.55);
          pad.stop(tf + 0.55);
        },
      };
    },
    // "Lub-dub" de latido, sin nada más encima — la opción más minimalista.
    latidos: (ctx, destino) => {
      let activo = true;
      let timeoutId = null;
      function golpe(tp, freq, peak, dur) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, tp);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.4, tp + dur);
        gain.gain.setValueAtTime(peak, tp);
        gain.gain.exponentialRampToValueAtTime(0.001, tp + dur);
        osc.connect(gain);
        gain.connect(destino || ctx.destination);
        osc.start(tp);
        osc.stop(tp + dur + 0.02);
      }
      function latir() {
        if (!activo) return;
        const tp = ctx.currentTime;
        golpe(tp, 140, 0.65, 0.16); // "lub"
        golpe(tp + 0.22, 120, 0.5, 0.14); // "dub"
        timeoutId = setTimeout(latir, 950);
      }
      latir();
      return {
        stop() {
          activo = false;
          clearTimeout(timeoutId);
        },
      };
    },
    // Arpegio synth pulsante, más energético/videojuego que las demás.
    electronico: (ctx, destino) => {
      let activo = true;
      let timeoutId = null;
      let paso = 0;
      const notas = [220, 277.18, 329.63, 277.18];
      function pulso() {
        if (!activo) return;
        tono(ctx, ctx.currentTime, notas[paso % notas.length], 0.16, { type: 'sawtooth', peak: 0.22, destino });
        paso++;
        timeoutId = setTimeout(pulso, 170);
      }
      pulso();
      return {
        stop() {
          activo = false;
          clearTimeout(timeoutId);
        },
      };
    },
  },
};

// Reproduce un sonido de una sola vez (aviso "cerca de ganar" o fanfarria de
// BINGO) según la config que llega de /settings/public (SettingsContext).
function reproducirSonido(categoria, config) {
  if (!config || config.tipo === 'off') return;
  try {
    if (config.tipo === 'custom' && config.url) {
      const audio = new Audio(config.url);
      audio.volume = 0.6;
      audio.play().catch(() => {});
      return;
    }
    const ctx = getAudioCtx();
    const fn = ctx && SOUND_PRESETS[categoria] && SOUND_PRESETS[categoria][config.nombre];
    if (fn) fn(ctx);
  } catch (e) { /* Web Audio no disponible, no es crítico */ }
}

// config.volumen es 0-100 (% del nivel original ya afinado por preset/
// archivo — 100 preserva el volumen de siempre); undefined también cae en
// 100 para no cambiar el comportamiento de llamadas viejas.
function volumenMultiplicador(config) {
  const v = config && config.volumen;
  return (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 100) / 100;
}

// Arranca un sonido/loop de música de tensión (preset o archivo propio).
// `loop` controla si se repite indefinidamente (lo corta quien llama,
// nunca solo); `onFinalizar` solo aplica a un archivo propio sin loop —
// avisa cuando termina por su cuenta, para poder disparar de nuevo en la
// próxima racha de tensión. El handle devuelto trae `setVolumen(mult)`
// además de `stop()`, para poder mover el volumen en vivo mientras suena
// (ver el medidor de volumen en Configuración -> Sonido).
function iniciarSonidoMusica(config, { loop, onFinalizar } = {}) {
  const mult = volumenMultiplicador(config);
  if (config.tipo === 'custom' && config.url) {
    const audio = new Audio(config.url);
    audio.loop = !!loop;
    audio.volume = 0.35 * mult;
    if (!loop && onFinalizar) audio.addEventListener('ended', onFinalizar, { once: true });
    audio.play().catch(() => {});
    return { stop: () => audio.pause(), setVolumen: (m) => { audio.volume = 0.35 * m; } };
  }
  const ctx = getAudioCtx();
  const fn = ctx && SOUND_PRESETS.musica[config.nombre];
  if (!fn) return null;
  const masterGain = ctx.createGain();
  masterGain.gain.value = mult;
  masterGain.connect(ctx.destination);
  const handle = fn(ctx, masterGain);
  if (!handle) return null;
  return {
    stop: () => { handle.stop(); masterGain.disconnect(); },
    setVolumen: (m) => { masterGain.gain.value = m; },
  };
}

// Controla la música de tensión según `activo` (hay o no cartones "cerca de
// ganar") y el modo elegido en Configuración:
// - 'continuo' (default, comportamiento original): suena mientras `activo`
//   sea true, se corta apenas deja de serlo.
// - 'una_vez': un solo disparo por cada racha de tensión (flanco de subida
//   de `activo`) — no se corta si la tensión termina antes, y no vuelve a
//   sonar hasta la próxima racha.
// - 'duracion': igual que 'una_vez' pero con un tiempo fijo configurable
//   (config.duracionSeg) en vez de la duración natural/por defecto.
function useMusicaTension(activo, config) {
  const stRef = useRef({ prevActivo: false, handle: null, timeoutId: null, ducked: false });

  // Corta cualquier música en curso al desmontar (ej. salir de la sala de juego).
  useEffect(() => () => {
    clearTimeout(stRef.current.timeoutId);
    stRef.current.handle && stRef.current.handle.stop();
  }, []);

  useEffect(() => {
    const st = stRef.current;
    const subiendo = activo && !st.prevActivo;
    const bajando = !activo && st.prevActivo;
    st.prevActivo = activo;
    if (!config || config.tipo === 'off') return;
    const modo = config.modo || 'continuo';

    try {
      if (modo === 'continuo') {
        if (subiendo) st.handle = iniciarSonidoMusica(config, { loop: true });
        else if (bajando && st.handle) { st.handle.stop(); st.handle = null; }
        return;
      }

      if (!subiendo || st.handle) return; // un solo disparo por racha, sin solaparse consigo mismo
      const limpiar = () => { st.handle = null; };
      if (modo === 'duracion') {
        st.handle = iniciarSonidoMusica(config, { loop: true });
        st.timeoutId = setTimeout(() => { st.handle && st.handle.stop(); limpiar(); }, (config.duracionSeg || 8) * 1000);
      } else if (config.tipo === 'custom') {
        // 'una_vez' con archivo propio: se deja terminar solo, sin loop.
        st.handle = iniciarSonidoMusica(config, { loop: false, onFinalizar: limpiar });
      } else {
        // 'una_vez' con preset (sin fin natural, es un loop generado): se
        // limita a una duración corta fija.
        st.handle = iniciarSonidoMusica(config, { loop: true });
        st.timeoutId = setTimeout(() => { st.handle && st.handle.stop(); limpiar(); }, 6000);
      }
    } catch (e) { /* Web Audio no disponible, no es crítico */ }
  }, [activo, config && config.tipo, config && config.nombre, config && config.url, config && config.modo, config && config.duracionSeg]);

  // Si el admin mueve el volumen mientras la música ya está sonando, se
  // ajusta en vivo sin cortar ni reiniciar el loop en curso.
  useEffect(() => {
    if (stRef.current.handle) stRef.current.handle.setVolumen(volumenMultiplicador(config));
  }, [config && config.volumen]);

  // "Duckea" la música mientras se anuncia un número por voz (ver
  // anunciarNumero) -- la voz siempre tiene que escucharse por encima. Idempotente:
  // llamar duckMusica()/unduckMusica() varias veces seguidas no hace nada raro,
  // así que cada anuncio puede llamarlas sin llevar la cuenta de si ya estaba
  // duckeada por un anuncio anterior en la misma racha.
  function duckMusica() {
    const st = stRef.current;
    if (st.handle && !st.ducked) {
      st.ducked = true;
      st.handle.setVolumen(volumenMultiplicador(config) * 0.15);
    }
  }
  function unduckMusica() {
    const st = stRef.current;
    if (st.handle && st.ducked) {
      st.ducked = false;
      st.handle.setVolumen(volumenMultiplicador(config));
    }
  }
  return { duckMusica, unduckMusica };
}

function colLetter(n) {
  if (n <= 15) return 'B';
  if (n <= 30) return 'I';
  if (n <= 45) return 'N';
  if (n <= 60) return 'G';
  return 'O';
}

// Un color distinto por letra (B azul, I rojo, N verde, G rosa, O índigo). Ojo: purple/fuchsia/violet están remapeados a naranja en el tema, por eso no se usan.
const COL_COLORS = { B: 'bg-sky-500', I: 'bg-red-500', N: 'bg-emerald-500', G: 'bg-pink-500', O: 'bg-indigo-500' };

// Anuncio por voz de un número cantado, con la voz nativa del navegador
// (gratis, sin backend) -- si el navegador no soporta Web Speech API, no
// hace nada (no rompe el resto de la app). Llamadas sucesivas se encolan
// solas (comportamiento por defecto de speechSynthesis), no se pisan entre sí.
// `onStart`/`onEnd` son los duckMusica()/unduckMusica() de useMusicaTension --
// la voz siempre tiene que escucharse por encima de la música de tensión.
// anunciarNumero: sin retraso. Si todavía se está diciendo un número (o hay otros en cola)
// cuando entra uno nuevo, se corta lo anterior y se dice el ÚLTIMO de inmediato: antes
// los números se encolaban y la voz iba quedando cada vez más atrás de lo que se cantaba.
// Si llegan varios casi juntos solo se dice el más reciente.
const VOZ_BINGO_BASE = 'https://panel.juegosonline.store/voz-bingo';
const VOZ_BINGO_VER = 'v=3';
const BOLAS_JERGA = new Set([3, 5, 7, 9, 11, 14, 17, 20, 22, 24, 26, 28, 31, 33, 35, 37, 40, 43, 45, 48, 50, 52, 54, 56, 59, 61, 64, 66, 67, 69, 71, 72, 74, 75]);
const MIN_CANTADOS_JERGA = 38; // mitad de las 75 bolillas
const vozBufferCache = new Map();  // url -> AudioBuffer (decodificado en RAM, latencia <10ms)
const vozRawCache = new Map();     // url -> ArrayBuffer (descargado en RAM)
const vozFetchEnCurso = new Map(); // url -> Promise<ArrayBuffer|null>
const vozBlobCache = new Map();    // url -> objectURL (fallback instantáneo si Web Audio no está disponible)
let vozSourceActual = null;
let vozAudioActual = null;
let anuncioActual = 0;
let ultimoCorteVoz = 0;
let ultimoNumeroAnunciado = null;
let ultimoAnuncioTs = 0;
let precargaVozBaseIniciada = false;
let precargaVozJergaIniciada = false;
const precargaAnimoIniciada = new Set();

// Desbloquea Web Audio en móviles (iOS Safari / Android Chrome) con el primer
// toque o tecla del usuario, para que las bolillas suenen sin retraso ni bloqueos.
(function instalarDesbloqueoVoz() {
  if (typeof window === 'undefined') return;
  const desbloquear = () => {
    try {
      const ctx = getAudioCtx();
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const s = ctx.createBufferSource();
        s.buffer = ctx.createBuffer(1, 1, 22050);
        s.connect(ctx.destination);
        s.start(0);
      }
    } catch (e) {}
    window.removeEventListener('pointerdown', desbloquear);
    window.removeEventListener('touchstart', desbloquear);
    window.removeEventListener('keydown', desbloquear);
  };
  window.addEventListener('pointerdown', desbloquear, { passive: true });
  window.addEventListener('touchstart', desbloquear, { passive: true });
  window.addEventListener('keydown', desbloquear, { passive: true });
})();

function urlVozBola(num, usarJerga) {
  return usarJerga
    ? `${VOZ_BINGO_BASE}/jerga/${num}.mp3?${VOZ_BINGO_VER}`
    : `${VOZ_BINGO_BASE}/${num}.mp3?${VOZ_BINGO_VER}`;
}

function detenerVozActual() {
  if (vozSourceActual) {
    try { vozSourceActual.onended = null; vozSourceActual.stop(0); } catch (e) {}
    vozSourceActual = null;
  }
  if (vozAudioActual) {
    try {
      vozAudioActual.onplay = null;
      vozAudioActual.onended = null;
      vozAudioActual.onerror = null;
      vozAudioActual.pause();
      vozAudioActual.currentTime = 0;
    } catch (e) {}
    vozAudioActual = null;
  }
  try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) {}
}

function decodificarRaw(url, raw) {
  if (vozBufferCache.has(url)) return Promise.resolve(vozBufferCache.get(url));
  const ctx = audioCtxSingleton || getAudioCtx();
  if (!ctx || !raw) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const p = ctx.decodeAudioData(
        raw.slice(0),
        (buf) => { vozBufferCache.set(url, buf); resolve(buf); },
        () => resolve(null)
      );
      if (p && typeof p.then === 'function') {
        p.then((buf) => { if (buf) vozBufferCache.set(url, buf); resolve(buf || null); }).catch(() => resolve(null));
      }
    } catch (e) { resolve(null); }
  });
}

function precargarUrlVoz(url, decodificar = true) {
  if (vozBufferCache.has(url)) return Promise.resolve(vozBufferCache.get(url));
  if (vozRawCache.has(url)) {
    return decodificar ? decodificarRaw(url, vozRawCache.get(url)) : Promise.resolve(vozRawCache.get(url));
  }
  let prom = vozFetchEnCurso.get(url);
  if (!prom) {
    prom = fetch(url, { mode: 'cors', cache: 'force-cache' })
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((raw) => {
        if (raw && raw.byteLength > 0) vozRawCache.set(url, raw);
        return raw;
      })
      .catch(() => null)
      .finally(() => { vozFetchEnCurso.delete(url); });
    vozFetchEnCurso.set(url, prom);
  }
  if (!decodificar) return prom;
  return prom.then((raw) => (raw ? decodificarRaw(url, raw) : null));
}

function precargarLoteUrls(urls, concurrencia = 6) {
  const cola = urls.filter((u) => !vozBufferCache.has(u) && !vozRawCache.has(u) && !vozFetchEnCurso.has(u));
  if (!cola.length) return;
  let idx = 0;
  function worker() {
    if (idx >= cola.length) return;
    const url = cola[idx++];
    precargarUrlVoz(url, !!audioCtxSingleton).finally(worker);
  }
  const n = Math.min(concurrencia, cola.length);
  for (let i = 0; i < n; i++) worker();
}

function precargarVocesBase(excluidos = []) {
  if (precargaVozBaseIniciada) return;
  precargaVozBaseIniciada = true;
  const ya = new Set((excluidos || []).map(Number));
  const pendientes = [];
  for (let i = 1; i <= 75; i++) {
    if (!ya.has(i)) pendientes.push(urlVozBola(i, false));
  }
  precargarLoteUrls(pendientes, 6);
}

function precargarVocesJerga(excluidos = []) {
  if (precargaVozJergaIniciada) return;
  precargaVozJergaIniciada = true;
  const ya = new Set((excluidos || []).map(Number));
  const pendientes = [];
  BOLAS_JERGA.forEach((n) => {
    if (!ya.has(n)) pendientes.push(urlVozBola(n, true));
  });
  precargarLoteUrls(pendientes, 4);
}

function precargarAnimoCartonLleno(nombre) {
  const n = String(nombre || '').trim();
  if (!n) return;
  const key = n.toLowerCase();
  if (precargaAnimoIniciada.has(key)) return;
  precargaAnimoIniciada.add(key);
  precargarLoteUrls([
    `${VOZ_ANIMO_URL}?nombre=${encodeURIComponent(n)}&slot=1`,
    `${VOZ_ANIMO_URL}?nombre=${encodeURIComponent(n)}&slot=2`,
  ], 2);
}

function anunciarNumeroFallback(n, { onStart, onEnd } = {}) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(`${colLetter(n)}, ${n}`);
  u.lang = 'es-ES';
  u.rate = 1.05;
  if (onStart) u.onstart = onStart;
  if (onEnd) { u.onend = onEnd; u.onerror = onEnd; }
  const synth = window.speechSynthesis;
  const mio = ++anuncioActual;
  if (synth.speaking || synth.pending || Date.now() - ultimoCorteVoz < 150) {
    if (synth.speaking || synth.pending) { synth.cancel(); ultimoCorteVoz = Date.now(); }
    setTimeout(() => { if (mio === anuncioActual) synth.speak(u); }, 60);
  } else {
    synth.speak(u);
  }
}

function reproducirUrlVoz(url, { mio, onStart, onEnd, onFallback, mime = 'audio/mpeg' } = {}) {
  let termino = false;
  const fin = () => {
    if (termino) return;
    termino = true;
    if (onEnd) onEnd();
  };

  const reproducirConAudioHtml = () => {
    if (mio !== anuncioActual) return;
    try {
      let srcUrl = url;
      const raw = vozRawCache.get(url);
      if (raw) {
        if (!vozBlobCache.has(url)) {
          vozBlobCache.set(url, URL.createObjectURL(new Blob([raw], { type: mime })));
        }
        srcUrl = vozBlobCache.get(url);
      }
      const audio = new Audio(srcUrl);
      audio.preload = 'auto';
      vozAudioActual = audio;
      audio.onplay = () => { if (mio === anuncioActual && onStart) onStart(); };
      audio.onended = () => {
        if (vozAudioActual === audio) vozAudioActual = null;
        fin();
      };
      audio.onerror = () => {
        if (vozAudioActual === audio) vozAudioActual = null;
        if (mio === anuncioActual && onFallback) onFallback();
        else fin();
      };
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (vozAudioActual === audio) vozAudioActual = null;
          if (mio === anuncioActual && onFallback) onFallback();
          else fin();
        });
      }
    } catch (e) {
      if (mio === anuncioActual && onFallback) onFallback();
      else fin();
    }
  };

  const reproducirBuffer = (ctx, buf) => {
    if (mio !== anuncioActual) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      vozSourceActual = src;
      src.onended = () => {
        if (vozSourceActual === src) vozSourceActual = null;
        fin();
      };
      if (onStart) onStart();
      src.start(0);
    } catch (e) {
      reproducirConAudioHtml();
    }
  };

  const ctx = getAudioCtx();
  if (ctx) {
    const iniciarWebAudio = (buf) => {
      if (mio !== anuncioActual) return;
      if (!buf) { reproducirConAudioHtml(); return; }
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
          if (mio !== anuncioActual) return;
          if (ctx.state === 'running') reproducirBuffer(ctx, buf);
          else reproducirConAudioHtml();
        }).catch(reproducirConAudioHtml);
      } else {
        reproducirBuffer(ctx, buf);
      }
    };

    const bufListo = vozBufferCache.get(url);
    if (bufListo) {
      iniciarWebAudio(bufListo);
      return;
    }
    precargarUrlVoz(url, true).then(iniciarWebAudio).catch(reproducirConAudioHtml);
    return;
  }

  reproducirConAudioHtml();
}

function anunciarNumero(n, { onStart, onEnd, totalCantados = 0 } = {}) {
  const num = Number(n);
  if (!Number.isInteger(num) || num < 1 || num > 75) return;
  const ahora = Date.now();
  if (num === ultimoNumeroAnunciado && ahora - ultimoAnuncioTs < 4000) return;
  ultimoNumeroAnunciado = num;
  ultimoAnuncioTs = ahora;
  const mio = ++anuncioActual;
  detenerVozActual();
  const usarJerga = totalCantados >= MIN_CANTADOS_JERGA && BOLAS_JERGA.has(num);
  const urlVoz = urlVozBola(num, usarJerga);
  reproducirUrlVoz(urlVoz, {
    mio,
    onStart,
    onEnd,
    onFallback: () => anunciarNumeroFallback(num, { onStart, onEnd }),
  });
}

// Igual que anunciarNumero pero para un texto arbitrario (ver
// RecordatorioPago) -- solo suena mientras la pestaña siga abierta (aunque
// esté minimizada o el navegador esté en otra app); si el navegador
// realmente la cierra/mata, ahí la única forma de avisar es la notificación
// push nativa (ver frontend/sw.js), que no puede hablar.

const VOZ_ANIMO_URL = 'https://panel.juegosonline.store/api/voz-animo';
function reproducirAnimoCartonLleno(nombre, slot, { onStart, onEnd } = {}) {
  const n = String(nombre || '').trim();
  if (!n) return;
  const mio = ++anuncioActual;
  detenerVozActual();
  const url = `${VOZ_ANIMO_URL}?nombre=${encodeURIComponent(n)}&slot=${slot === 2 ? 2 : 1}`;
  reproducirUrlVoz(url, { mio, onStart, onEnd, mime: 'audio/wav' });
}

function siguienteSlotAnimoCartonLleno(sorteo, totalCantados) {
  if (!sorteo || !sorteo.id) return 0;
  const figs = sorteo.figuras || [];
  const llenoActivo = figs.some((f) => (f.patron === 'carton_lleno' || f.patron === 'carton_lleno_picado') && !(f.ganadores && f.ganadores.length));
  const otrasActivas = figs.some((f) => f.patron !== 'carton_lleno' && f.patron !== 'carton_lleno_picado' && !(f.ganadores && f.ganadores.length));
  if (!llenoActivo || otrasActivas) return 0;
  const key = 'animo_lleno_' + sorteo.id;
  let st = null;
  try { st = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
  if (!st || typeof st.inicio !== 'number') {
    st = { inicio: totalCantados, slots: [] };
    try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) {}
  }
  const slots = Array.isArray(st.slots) ? st.slots : [];
  if (slots.length >= 2) return 0;
  let elegido = 0;
  if (!slots.includes(1) && totalCantados >= Math.max(st.inicio + 3, 20)) elegido = 1;
  else if (slots.includes(1) && !slots.includes(2) && totalCantados >= st.inicio + 14) elegido = 2;
  if (!elegido) return 0;
  st.slots = [...slots, elegido];
  try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) {}
  return elegido;
}

function anunciarTexto(texto) {
  if (!('speechSynthesis' in window) || !texto) return;
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = 'es-ES';
  u.rate = 0.95;
  window.speechSynthesis.speak(u);
}

// Convierte la clave pública VAPID (base64url, la que devuelve el backend)
// al Uint8Array que pide PushManager.subscribe -- transformación estándar,
// documentada en cualquier guía de Web Push (no es específica de este repo).
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

// ---------------------------------------------------------------------------
// Auth context
// ---------------------------------------------------------------------------
const AuthContext = createContext(null);
function useAuth() { return useContext(AuthContext); }

function AuthProvider({ children }) {
  const [token, setToken] = useState(localStorage.getItem('bingo_token'));
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    apiFetch('/auth/me')
      .then((d) => setUser(d.user))
      .catch((e) => {
        // Mismo cuidado que en la sala de juego: solo un 401/403 real (token
        // inválido o vencido) debe desloguear. Un fallo de red transitorio
        // (app recién abierta sin conexión todavía, timeout) no debe borrar
        // la sesión — antes cualquier error acá deslogueaba al jugador sin
        // motivo real.
        if (e && e.status !== 401 && e.status !== 403) return;
        localStorage.removeItem('bingo_token');
        setToken(null);
      })
      .finally(() => setLoading(false));
  }, [token]);

  function login(tok, u) {
    localStorage.setItem('bingo_token', tok);
    setToken(tok);
    setUser(u);
  }
  function logout() {
    localStorage.removeItem('bingo_token');
    setToken(null);
    setUser(null);
  }
  function refreshUser() {
    return apiFetch('/auth/me').then((d) => setUser(d.user));
  }

  return (
    <AuthContext.Provider value={{ token, user, login, logout, loading, refreshUser, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

// ---------------------------------------------------------------------------
const DEFAULT_LOGIN_SUBTITLE = 'Compra tus cartones';

// Settings context (config global, ej. link del grupo de WhatsApp)
// ---------------------------------------------------------------------------
const SettingsContext = createContext(null);
function useSettings() { return useContext(SettingsContext); }

const DEFAULT_SOUND_CONFIG = {
  alerta: { tipo: 'preset', nombre: 'arpegio' },
  fanfarria: { tipo: 'preset', nombre: 'fanfarria' },
  musica: { tipo: 'off', modo: 'continuo', duracionSeg: 8 },
};

function SettingsProvider({ children }) {
  const { token } = useAuth();
  const [whatsappLink, setWhatsappLink] = useState('');
  const [whatsappPagoLink, setWhatsappPagoLink] = useState('');
  const [logoUrl, setLogoUrl] = useState(() => (typeof window !== 'undefined' && window.__BINGO_INITIAL_LOGO__) || '');
  const [cartonFondoUrl, setCartonFondoUrl] = useState('');
  const [cardTheme, setCardTheme] = useState(DEFAULT_CARD_THEME);
  const [cardShape, setCardShape] = useState('circulo');
  const [bloqueoCartonesPendientes, setBloqueoCartonesPendientes] = useState(false);
  const [loginSubtitle, setLoginSubtitle] = useState(DEFAULT_LOGIN_SUBTITLE);
  const [soundConfig, setSoundConfig] = useState(DEFAULT_SOUND_CONFIG);

  function refresh() {
    return Promise.all([
      apiFetch('/settings/whatsapp').then((d) => setWhatsappLink(d.link || '')),
      apiFetch('/settings/whatsapp-pago').then((d) => setWhatsappPagoLink(d.link || '')),
    ]);
  }
  // Público (sin login): el logo, el tema, la forma de marcado, el mensaje
  // bajo el logo y el sonido/música elegidos hacen falta antes de
  // identificarse (pantalla de acceso, "Consulta tu Carta", sala de juego).
  function refreshLogo() {
    return apiFetch('/settings/public').then((d) => {
      setLogoUrl(d.logoUrl || '');
      try { window.__BINGO_LOGO_URL__ = d.logoUrl || ''; } catch (e) {}
      setCartonFondoUrl(d.cartonFondoUrl || '');
      setCardTheme(d.cardTheme || DEFAULT_CARD_THEME);
      setCardShape(d.cardShape || 'circulo');
      setBloqueoCartonesPendientes(!!d.bloqueoCartonesPendientes);
      setLoginSubtitle(d.loginSubtitle || DEFAULT_LOGIN_SUBTITLE);
      setSoundConfig(d.sonido || DEFAULT_SOUND_CONFIG);
    });
  }
  useEffect(() => { if (token) refresh(); }, [token]);
  useEffect(refreshLogo, []);
  useEffect(() => { try { if (logoUrl) window.__BINGO_LOGO_URL__ = logoUrl; } catch (e) {} }, [logoUrl]);
  useEffect(() => {
    const href = logoUrl || '/logo.png';
    document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((el) => {
      el.setAttribute('href', href);
    });
  }, [logoUrl]);

  return (
    <SettingsContext.Provider value={{ whatsappLink, whatsappPagoLink, refresh, logoUrl, cartonFondoUrl, refreshLogo, cardTheme, cardShape, bloqueoCartonesPendientes, loginSubtitle, soundConfig }}>
      {children}
    </SettingsContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// UI genéricos
// ---------------------------------------------------------------------------
const Card = React.forwardRef(function Card({ children, className }, ref) {
  return (
    <div ref={ref} className={`bg-slate-900/60 border border-bingopurple/30 rounded-2xl shadow-glow p-5 ${className || ''}`}>
      {children}
    </div>
  );
});

function Button({ children, variant = 'primary', className, ...props }) {
  const base = 'px-4 py-2 rounded-xl font-semibold text-sm transition active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed';
  const styles = {
    primary: 'bg-gradient-to-r from-bingopurple to-bingoviolet text-white hover:brightness-110 shadow-glow',
    ghost: 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700',
    danger: 'bg-red-600/80 text-white hover:bg-red-500',
    success: 'bg-emerald-600/80 text-white hover:bg-emerald-500',
  };
  return <button className={`${base} ${styles[variant]} ${className || ''}`} {...props}>{children}</button>;
}

function Input(props) {
  return (
    <input
      {...props}
      className={`w-full bg-slate-800/70 border border-slate-700 focus:border-bingoaccent focus:outline-none rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 ${props.className || ''}`}
    />
  );
}

function Select({ children, ...props }) {
  return (
    <select {...props} className={`w-full bg-slate-800/70 border border-slate-700 focus:border-bingoaccent focus:outline-none rounded-lg px-3 py-2 text-sm text-slate-100 ${props.className || ''}`}>
      {children}
    </select>
  );
}

function Label({ children }) {
  return <label className="block text-xs uppercase tracking-wide text-slate-400 mb-1">{children}</label>;
}

function Badge({ children, tone = 'purple' }) {
  const tones = {
    purple: 'bg-bingopurple/30 text-violet-200 border-bingopurple/50',
    green: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    yellow: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    red: 'bg-red-500/20 text-red-300 border-red-500/40',
    gray: 'bg-slate-600/20 text-slate-300 border-slate-500/40',
  };
  return <span className={`text-[11px] px-2 py-0.5 rounded-full border ${tones[tone]}`}>{children}</span>;
}

// Botón a un grupo de WhatsApp (links configurables por el admin en Configuración).
// `grupo="pago"` usa el grupo donde se coordinan los pagos; por defecto usa el
// grupo donde se cantan los BINGO. Son links distintos — no se renderiza si el
// que corresponde todavía no se ha configurado.
function WhatsAppButton({ className, grupo }) {
  const { whatsappLink, whatsappPagoLink } = useSettings();
  const esPago = grupo === 'pago';
  const link = esPago ? whatsappPagoLink : whatsappLink;
  if (!link) return null;
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      className={`block text-center px-4 py-2 rounded-xl font-semibold text-sm transition active:scale-95 bg-emerald-600/80 text-white hover:bg-emerald-500 ${className || ''}`}
    >
      {esPago ? '📲 Ir al grupo de pago' : '📲 Ir al grupo de WhatsApp'}
    </a>
  );
}
// `centerTitle`: para modales celebratorios (Compra Registrada, ¡BINGO!) donde
// el título es el protagonista visual -- ahí la fila título-a-la-izquierda +
// × a-la-derecha (el layout normal) se leía como "descentrado". El resto de
// los modales sigue con el layout de siempre, sin tocarlos.
function Modal({ title, onClose, children, wide, centerTitle }) {
  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
      <div className={`relative bg-slate-900 border border-bingopurple/40 rounded-2xl shadow-glow p-5 w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto pop-in`}>
        {centerTitle ? (
          <>
            <h3 className="text-lg font-bold text-violet-200 text-center mb-4 px-6">{title}</h3>
            <button onClick={onClose} className="absolute top-4 right-4 text-slate-400 hover:text-white text-xl leading-none">&times;</button>
          </>
        ) : (
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-violet-200">{title}</h3>
            <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">&times;</button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

function Spinner() {
  return <div className="flex items-center justify-center py-10"><div className="w-8 h-8 border-4 border-bingopurple border-t-transparent rounded-full animate-spin"></div></div>;
}

// ---------------------------------------------------------------------------
// Mockup de WhatsApp — usado por "WhatsApp Live" (WhatsappLivePanel) para
// previsualizar cómo se ve el mensaje antes de copiarlo. Los colores acá son
// los de WhatsApp real (fijos), no los del tema de la app — es una vista
// previa de una app externa, no participa del claro/oscuro de BINGOSUERTE.
// ---------------------------------------------------------------------------
function WhatsappBubbleLinea({ texto }) {
  const partes = texto.split(/(\*[^*]+\*)/g);
  return partes.map((p, i) => (p.length > 1 && p.startsWith('*') && p.endsWith('*'))
    ? <strong key={i}>{p.slice(1, -1)}</strong>
    : <React.Fragment key={i}>{p}</React.Fragment>);
}

function WhatsappBubble({ texto }) {
  if (!texto) return null;
  const hora = new Date().toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit', hour12: true });
  return (
    <div className="max-w-md ml-auto bg-[#dcf8c6] rounded-lg rounded-tr-none shadow px-3 py-2">
      <div className="whitespace-pre-wrap break-words font-sans text-[13px] text-slate-900 leading-snug max-h-96 overflow-y-auto pr-1">
        {texto.split('\n').map((linea, i) => <div key={i}>{linea ? <WhatsappBubbleLinea texto={linea} /> : ' '}</div>)}
      </div>
      <div className="text-right text-[11px] text-slate-500 mt-1">{hora} <span className="text-sky-500">✔✔</span></div>
    </div>
  );
}

// Encabezado verde tipo "chat" + fondo con textura, para que WhatsappBubble
// se vea dentro de un marco reconocible como WhatsApp.
function WhatsappChatFrame({ titulo, subtitulo, logoUrl, children }) {
  return (
    <div className="rounded-xl overflow-hidden border border-slate-700">
      <div className="bg-emerald-700 px-4 py-3 flex items-center gap-2">
        <div className="w-8 h-8 rounded-full bg-emerald-900/40 flex items-center justify-center text-lg shrink-0 overflow-hidden">
          {logoUrl ? <img src={logoUrl} alt={titulo} className="w-full h-full object-cover" /> : '💬'}
        </div>
        <div>
          <div className="text-white font-semibold text-sm leading-tight">{titulo}</div>
          <div className="text-emerald-200 text-xs leading-tight">{subtitulo}</div>
        </div>
      </div>
      <div className="p-4" style={{ background: '#e5ddd5' }}>
        {children}
      </div>
    </div>
  );
}

// Matriz 5x5 de vista previa de un patrón/figura
// `badge`: marca chica en la esquina para distinguir visualmente figuras que
// comparten la misma máscara que otra (hoy solo carton_lleno_picado, cuya
// máscara es igual a carton_lleno a propósito -- misma figura, ronda
// distinta) -- sin este badge, las dos se ven como el mismo cuadrito lleno.
function PatternGrid({ mask, size = 16, badge }) {
  if (!mask) return null;
  return (
    <div className="relative inline-block">
      <div className="grid grid-cols-5 gap-0.5 inline-grid">
        {mask.map((row, r) => row.map((v, c) => (
          <div key={r + '-' + c} style={{ width: size, height: size }}
            className={`rounded-sm ${v ? 'bg-gradient-to-br from-bingopurple to-bingoaccent' : 'bg-slate-700/60'}`} />
        )))}
      </div>
      {badge && (
        <span className="absolute -top-1.5 -right-1.5 text-[10px] leading-none bg-amber-400 text-slate-900 rounded-full w-3.5 h-3.5 flex items-center justify-center font-black shadow">{badge}</span>
      )}
    </div>
  );
}

// Único caso hoy: carton_lleno_picado reusa la máscara de carton_lleno
// (misma figura física, ronda extra) -- este badge es lo que las distingue
// a simple vista en cualquier listado.
function badgeDePatron(patron) { return patron === 'carton_lleno_picado' ? '2' : null; }

// ---------------------------------------------------------------------------
// Modo "legible" de los cartones (prop `legible` de MiniCard/ComboCard).
//
// Los cartones combinan 3 cosas que cambian de un caso a otro: el TEMA
// visual (fondo de las casillas, color del texto), el COLOR del sorteo (las
// casillas marcadas) y el TAMAÑO con el que cada pantalla dibuja el cartón.
// Cualquier combinación puede quedar con poco contraste (texto claro sobre
// fondo claro, blanco sobre amarillo en la figura ganadora, etc.) o con
// números diminutos. En vez de afinar tema por tema, este modo CALCULA el
// contraste real (fórmula WCAG) de cada combinación y, si el color de texto
// que traería el tema no llega a 4.5:1, elige blanco u oscuro -- siempre hay
// uno que llega. Además agranda los números. Se usa en Reclamos, Consulta y
// las ventanas de BINGO; la sala de juego del jugador queda como siempre.
// ---------------------------------------------------------------------------
function parsearColor(c) {
  if (typeof c !== 'string') return null;
  const s = c.trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) { const h = m[1]; return { r: parseInt(h[0] + h[0], 16), g: parseInt(h[1] + h[1], 16), b: parseInt(h[2] + h[2], 16), a: 1 }; }
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) { const h = m[1]; return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 }; }
  m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  return null;
}
// Un color translúcido (ej. el crema rgba del tema de flores) se aplana sobre
// blanco para medir su contraste -- con 0.9 de opacidad lo de abajo casi no se nota.
function aplanarSobreBlanco(c) {
  return { r: Math.round(c.a * c.r + (1 - c.a) * 255), g: Math.round(c.a * c.g + (1 - c.a) * 255), b: Math.round(c.a * c.b + (1 - c.a) * 255), a: 1 };
}
function luminancia({ r, g, b }) {
  const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function razonContraste(a, b) {
  const la = luminancia(a); const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
const TEXTO_BLANCO = { r: 255, g: 255, b: 255, a: 1 };
const TEXTO_OSCURO = { r: 15, g: 23, b: 42, a: 1 }; // #0f172a
const aCss = (c) => `rgb(${c.r}, ${c.g}, ${c.b})`;
// Color de texto legible sobre TODOS los tonos de fondo dados (un degradé
// tiene varios). Prefiere el del tema si ya contrasta bien (así se conserva
// el estilo del tema donde ya se leía); si no, el mejor entre blanco y oscuro.
// Devuelve { color, claro, sombra }: `claro` = texto claro, `sombra` = halo
// del color contrario que ayuda a despegar el número del fondo.
function textoLegibleSobre(fondos, preferido) {
  const validos = fondos.filter(Boolean).map((f) => (f.a < 1 ? aplanarSobreBlanco(f) : f));
  if (!validos.length) validos.push(TEXTO_BLANCO);
  const peor = (t) => Math.min(...validos.map((f) => razonContraste(t, f)));
  let elegido = null;
  if (preferido && peor(preferido) >= 4.5) elegido = preferido;
  else elegido = peor(TEXTO_OSCURO) >= peor(TEXTO_BLANCO) ? TEXTO_OSCURO : TEXTO_BLANCO;
  const claro = luminancia(elegido) > 0.4;
  return {
    color: aCss(elegido),
    claro,
    sombra: claro ? '0 1px 2px rgba(0,0,0,0.65)' : '0 1px 0 rgba(255,255,255,0.45)',
  };
}
// Los dos tonos del degradé de una casilla marcada (CARD_COLOR_STYLES usa
// clases de Tailwind, que no se pueden medir, así que acá van los hex).
const CARD_MARK_HEX = {
  Verde: ['#10b981', '#047857'], Morado: ['#8b5cf6', '#7e22ce'], Amarillo: ['#fbbf24', '#d97706'],
  Azul: ['#3b82f6', '#1d4ed8'], Rojo: ['#ef4444', '#b91c1c'], Naranja: ['#f97316', '#c2410c'],
  Negro: ['#475569', '#0f172a'], Rosa: ['#ec4899', '#be185d'], Fucsia: ['#d946ef', '#a21caf'],
  Turquesa: ['#2dd4bf', '#0d9488'], Celeste: ['#22d3ee', '#0891b2'], 'Índigo': ['#6366f1', '#4338ca'],
  Dorado: ['#fde047', '#f59e0b'], Plateado: ['#d4d4d8', '#71717a'], Blanco: ['#f1f5f9', '#cbd5e1'],
  Vino: ['#be123c', '#881337'], Lima: ['#a3e635', '#65a30d'], Menta: ['#5eead4', '#34d399'],
  'Marrón': ['#b45309', '#78350f'], Gris: ['#6b7280', '#374151'],
};
const CARD_MARK_HEX_DEFECTO = ['#8b5cf6', '#a3e635'];
// Figura ganadora (amarillo-ámbar) y "cerca de ganar" (ámbar): fondos fijos.
const FONDOS_AMARILLOS = [parsearColor('#fbbf24'), parsearColor('#eab308')];
const FONDOS_AMBAR = [parsearColor('#f59e0b')];

// Miniatura de un cartón de bingo. El marcado real vive en carton.marcados
// (persistido en el servidor — ya no hay sorteador automático que "cante"
// números). onCellClick (opcional) hace clickeable cada casilla para marcar/
// desmarcar directo sobre el cartón. showCercaDeGanar (opcional, solo la sala
// de juego del propio jugador la activa) resalta el cartón y muestra qué
// figura(s)/número(s) le faltan para completar bingo.
// compact=true (default, usado en modales/paneles admin/vista lado-a-lado):
// tamaños chicos ya afinados para caber en columnas angostas. compact=false
// (vista "apilado" de la sala de juego): tamaños originales, más grandes y
// cómodos de tocar, para cuando el cartón tiene todo el ancho disponible.
// `respetarBloqueo` es la señal explícita de "esta vista es de un jugador
// (propio o consultando públicamente su carta), no de un admin" — la única
// que debe honrar el toggle "Bloquear cartones sin pago verificado" de
// Configuración. Es un prop aparte de `showCercaDeGanar` a propósito: la
// consulta pública ("Consulta tu Carta") también debe bloquear el cartón,
// pero no por eso empieza a mostrar los avisos de "cerca de ganar".
// numerosGrandes: solo agranda el tamaño de los números (sin tocar colores ni contraste) -- se usa en la sala de juego
// cuando el sorteo es de UN solo cartón (sin combo), para que se vean más grandes.
function MiniCard({ carton, onCellClick, showCercaDeGanar, letra, compact = true, enCombo = false, respetarBloqueo = false, resaltado = false, numerosGanadores, legible = false, numerosGrandes = false }) {
  const { logoUrl, cartonFondoUrl, cardTheme, cardShape, bloqueoCartonesPendientes } = useSettings();
  const cols = ['B', 'I', 'N', 'G', 'O'];
  const style = CARD_COLOR_STYLES[carton.color] || DEFAULT_CARD_STYLE;
  const tema = CARD_THEMES[cardTheme] || CARD_THEMES[DEFAULT_CARD_THEME];
  const marcadosSet = useMemo(() => new Set(carton.marcados || []), [carton.marcados]);
  const bloqueado = bloqueoCartonesPendientes && respetarBloqueo && carton.estado === 'vendido';
  const cerca = (showCercaDeGanar && !bloqueado) ? (carton.cercaDeGanar || []) : [];
  const cercaNumeros = useMemo(() => new Set(cerca.flatMap((f) => f.numeros)), [cerca]);
  // Números que forman la figura YA ganada (distinto de "cerca de ganar") --
  // se resaltan con su propio color/animación festiva sobre la celda ya
  // marcada, tanto en la vista del jugador que ganó como en la del admin.
  // `libre`: si el centro (LIBRE) es parte de la figura, se le pone un borde
  // sin animación (esa celda no "salta" como las numeradas).
  const ganadoraNumeros = useMemo(() => new Set(numerosGanadores?.numeros || []), [numerosGanadores]);
  const libreGanador = !!numerosGanadores?.libre;
  const plano = !!tema.plano;
  // Modo legible: color de texto calculado por contraste para cada tipo de
  // casilla (ver textoLegibleSobre). Con "Sin tema" (plano) las casillas ya
  // son claras sobre oscuro: solo se agranda y se arregla el resaltado.
  const leg = useMemo(() => {
    if (!legible) return null;
    const hexMarca = CARD_MARK_HEX[carton.color] || CARD_MARK_HEX_DEFECTO;
    const [ma, mb] = hexMarca.map(parsearColor);
    const medio = { r: Math.round((ma.r + mb.r) / 2), g: Math.round((ma.g + mb.g) / 2), b: Math.round((ma.b + mb.b) / 2), a: 1 };
    return {
      marcada: textoLegibleSobre([ma, mb, medio], null),
      ganadora: textoLegibleSobre(FONDOS_AMARILLOS, null),
      cerca: textoLegibleSobre(FONDOS_AMBAR, null),
      numero: plano ? null : textoLegibleSobre([parsearColor(tema.numeroFondo)], parsearColor(tema.numeroTexto)),
      headers: plano ? [] : [0, 1, 2, 3, 4].map((i) => textoLegibleSobre(
        [parsearColor(tema.headerColores[i])],
        parsearColor(Array.isArray(tema.headerTexto) ? tema.headerTexto[i] : tema.headerTexto),
      )),
    };
  }, [legible, carton.color, tema, plano]);
  // Fondo/borde del cartón: con tema, colores hex del tema (inline style);
  // "sin tema", clases Tailwind atadas al color del sorteo (como antes). Si el
  // admin subió una imagen de fondo personalizada (Configuración > Cartones),
  // se usa esa en vez del degradé del tema, con un tinte translúcido del color
  // del tema encima -- las celdas de números siguen pintando su propio fondo
  // sólido por separado (ver más abajo), así que la legibilidad de los
  // números no depende de este fondo; el tinte es solo para que la foto no
  // choque visualmente con los colores del tema.
  const cardStyle = plano
    ? undefined
    : cartonFondoUrl
    ? {
        backgroundImage: `linear-gradient(${tema.bordeColor}55, ${tema.bordeColor}55), url(${cartonFondoUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        borderColor: tema.bordeColor,
      }
    : { background: tema.cartonImagen ? `url("${tema.cartonImagen}") center / cover no-repeat, ${fondoCartonReal(tema)}` : fondoCartonReal(tema), borderColor: tema.bordeColor };
  return (
    <div
      className={`${plano ? '' : 'font-carton'} ${plano ? `bg-slate-800/70 ${style.border}` : ''} border-2 ${plano ? 'rounded-xl shadow' : 'rounded-2xl shadow-lg shadow-black/30'} ${compact ? 'p-1.5' : 'p-2'} ${cerca.length ? 'carton-cerca' : ''} ${resaltado ? 'carton-ganador' : ''}`}
      style={cardStyle}
    >
      {/* Nombre del tema visual activo — solo en la vista grande de un
          cartón suelto (no dentro de una carta combo, eso ya lo muestra
          ComboCard una sola vez arriba de todos sus cartones). Se usa
          `enCombo`, NO `letra`, para decidir esto — en algunos sorteos un
          cartón individual (fuera de cualquier combo) igual trae `letra`
          poblada en los datos, y con `!letra` el badge no aparecía ahí. */}
      {!plano && !compact && !enCombo && (
        <div className="flex justify-center mb-2">
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold"
            style={{ background: `${tema.bordeColor}22`, color: tema.bordeColor, border: `1px solid ${tema.bordeColor}66` }}
          >
            <span className="text-sm leading-none">{tema.libre}</span>
            {tema.nombre}
          </span>
        </div>
      )}
      {letra ? (
        // Dentro de una carta (combo): el cartón no tiene identidad propia —
        // la carta es la que se identifica (nombre, color, estado de pago).
        // Con tema: ficha redonda. "Sin tema": solo la letra en texto plano.
        plano ? (
          <div className={`text-center font-black text-slate-400 mb-1 ${compact ? 'text-[11px]' : 'text-sm'}`}>{letra}</div>
        ) : (
          <div className="flex justify-center mb-1">
            <span className={`inline-flex items-center justify-center rounded-full font-black bg-gradient-to-br ${style.mark} ${style.markText} shadow ${compact ? 'w-4 h-4 text-[9px]' : 'w-6 h-6 text-xs'}`}>{letra}</span>
          </div>
        )
      ) : plano ? (
        <div className={`flex items-center justify-between mb-1 px-1.5 py-0.5 rounded ${style.header}`}>
          <span className="text-xs font-bold">{`#${carton.numero}`}{carton.estado === 'pagado' ? ' ✅' : ''}</span>
          {carton.estado === 'vendido' ? (
            <span className="text-[10px] font-bold text-amber-400">⏳ Pendiente</span>
          ) : (
            <span className="text-[11px]">{carton.color}</span>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between mb-1.5 gap-1">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-black bg-gradient-to-r ${style.mark} ${style.markText} shadow ${compact ? 'text-[10px]' : legible ? 'text-xl px-3 py-1' : 'text-xs'}`}>
            {`#${carton.numero}`}{carton.estado === 'pagado' ? ' ✅' : ''}
          </span>
          {carton.estado === 'vendido' ? (
            <span className="text-[10px] font-bold text-amber-400">⏳ Pendiente</span>
          ) : (
            <span className="text-[11px] text-slate-400">{carton.color}</span>
          )}
        </div>
      )}
      {/* Encabezado B-I-N-G-O con el tema visual elegido en Configuración
          (ver CARD_THEMES) — look clásico de cartón de bingo, independiente
          del color/precio del sorteo. "Sin tema" no pinta nada acá. */}
      <div className="relative">
      <div style={{ containerType: 'inline-size' }} className={`grid grid-cols-[repeat(5,minmax(0,1fr))] mt-1 ${compact ? 'gap-0.5' : 'gap-1'} ${bloqueado ? 'blur-sm select-none' : ''}`}>
        {cols.map((c, i) => {
          const headerTxt = Array.isArray(tema.headerTexto) ? tema.headerTexto[i] : tema.headerTexto;
          return (
            <div
              key={c}
              className={`text-center font-black ${plano ? 'text-violet-400' : 'rounded-md shadow-sm'} ${legible ? (compact ? 'text-sm py-0.5' : 'text-lg py-1') : (compact ? 'text-[10px] py-0.5' : 'text-sm py-1')}`}
              style={plano ? undefined : {
                background: tema.headerColores[i],
                color: leg ? leg.headers[i].color : headerTxt,
                textShadow: leg ? leg.headers[i].sombra : (tema.glow ? `0 0 5px ${tema.headerColores[i]}, 0 0 10px ${tema.headerColores[i]}` : undefined),
              }}
            >
              {c}
            </div>
          );
        })}
        {carton.grid.map((row, r) => row.map((val, c) => {
          const shown = val === null || marcadosSet.has(val);
          const esCercaCelda = !shown && cercaNumeros.has(val);
          const esCeldaGanadora = shown && ganadoraNumeros.has(val);
          const clickable = !!onCellClick && val !== null && !bloqueado;
          const Tag = clickable ? 'button' : 'div';
          // Con tema: casillas marcadas/LIBRE = "bolita" redonda con brillo
          // (imitando una ficha de bingo real) si cardShape es 'circulo'
          // (elegido en Configuración), o se quedan cuadradas (mismos
          // colores) si es 'cuadrado'; sin marcar = celda cuadrada suave con
          // los colores hex del tema (numeroFondo/numeroTexto). "Sin tema":
          // todo cuadrado, sin ring/brillo, colores fijos — el look clásico
          // de antes (cardShape no le aplica). La "bolita"/celda marcada
          // SIEMPRE usa el color del sorteo (style.mark), nunca el tema.
          const shapeClass = plano
            ? 'rounded'
            : (cardShape === 'cuadrado' ? 'rounded-lg' : ((shown || esCercaCelda) ? 'rounded-full' : 'rounded-lg'));
          let cellClass = '';
          let cellStyle;
          if (val === null) {
            if (plano) { cellClass = `bg-slate-900/80 text-slate-300 font-semibold ${libreGanador ? 'ring-2 ring-amber-400' : ''}`; }
            else {
              cellClass = `text-white shadow-[inset_0_-3px_5px_rgba(0,0,0,0.35),inset_0_2px_3px_rgba(255,255,255,0.5)] ${libreGanador ? 'ring-2 ring-amber-400' : 'ring-2 ring-white/70'}`;
              cellStyle = { background: `linear-gradient(135deg, ${tema.headerColores[0]}, ${tema.bordeColor})` };
            }
          } else if (shown && esCeldaGanadora) {
            cellClass = plano
              ? 'bg-gradient-to-br from-amber-400 to-yellow-500 text-white font-black celda-ganadora'
              : 'bg-gradient-to-br from-amber-400 to-yellow-500 text-white font-black ring-2 ring-white/80 celda-ganadora shadow-[inset_0_-3px_5px_rgba(0,0,0,0.35),inset_0_2px_3px_rgba(255,255,255,0.5)]';
          } else if (shown) {
            cellClass = plano
              ? `bg-gradient-to-br ${style.mark} ${style.markText} font-bold`
              : `bg-gradient-to-br ${style.mark} ${style.markText} font-black ring-2 ring-white/60 shadow-[inset_0_-3px_5px_rgba(0,0,0,0.35),inset_0_2px_3px_rgba(255,255,255,0.5)]`;
          } else if (esCercaCelda) {
            cellClass = `bg-amber-500 text-white font-black celda-cerca ${plano ? '' : 'ring-2 ring-white/70'}`;
          } else if (plano) {
            cellClass = 'bg-slate-900/80 text-slate-300 font-semibold border border-white/5';
          } else {
            cellStyle = { background: tema.numeroFondo, color: tema.numeroTexto };
          }
          // Modo legible: el color del texto sale del contraste calculado (no
          // del que traiga el tema/clase), así ninguna combinación de tema,
          // color de sorteo y figura ganadora deja números invisibles.
          if (leg && val !== null) {
            if (shown && esCeldaGanadora) cellStyle = { color: leg.ganadora.color, textShadow: leg.ganadora.sombra };
            else if (shown) cellStyle = { color: leg.marcada.color, textShadow: leg.marcada.sombra };
            else if (esCercaCelda) cellStyle = { color: leg.cerca.color, textShadow: leg.cerca.sombra };
            else if (!plano) cellStyle = { background: tema.numeroFondo, color: leg.numero.color, textShadow: leg.numero.sombra };
          }
          // numerosGrandes: el número crece con el tamaño del cartón (7.5% del ancho del tablero, entre 14 y 42 px).
          if (val !== null) {
            if (numerosGrandes) cellStyle = { ...(cellStyle || {}), fontSize: 'clamp(14px, 7.5cqw, 42px)' };
            else if (!compact) cellStyle = { ...(cellStyle || {}), fontSize: 'clamp(10px, 9cqw, 34px)' }; // el número se achica con el cartón: nunca se sale de la casilla
          }
          const tamanoNumero = legible ? (compact ? 'text-[15px] font-extrabold' : 'text-xl font-extrabold') : numerosGrandes ? 'font-bold' : (compact ? 'text-[10px]' : 'text-base');
          return (
            <Tag key={r + '-' + c}
              type={clickable ? 'button' : undefined}
              onClick={clickable ? () => onCellClick(val) : undefined}
              style={cellStyle}
              className={`aspect-square flex items-center justify-center overflow-hidden leading-none ${shapeClass} ${cellClass} ${val === null ? (compact ? 'text-[8px]' : 'text-[9px]') : tamanoNumero} ${clickable ? 'cursor-pointer active:scale-95 transition' : ''}`}>
              {val === null ? (logoUrl ? <img src={logoUrl} alt="LIBRE" className="w-full h-full object-cover rounded-full" /> : (plano ? 'LIBRE' : tema.libre)) : val}
            </Tag>
          );
        }))}
      </div>
      {bloqueado && (
        // Colores fijos por `style` (no clases de Tailwind): el tema claro
        // reescribe text-amber-200/text-slate-300 a tonos oscuros para verse
        // bien sobre fondos claros, pero acá el fondo del candado siempre es
        // oscuro — con esas clases el texto quedaba casi invisible en tema
        // claro. Mismo criterio que owner-neon-board/-text, más abajo.
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-xl text-center px-2" style={{ background: 'rgba(2,6,23,0.85)' }}>
          <span className={compact ? 'text-3xl leading-none' : 'text-5xl leading-none'}>🔒</span>
          <span className={`font-black ${compact ? 'text-[10px]' : 'text-xs'}`} style={{ color: '#fde68a' }}>Pago pendiente</span>
          {!compact && <span className="text-[11px] leading-tight" style={{ color: '#e2e8f0' }}>Envía tu comprobante para ver tu cartón</span>}
        </div>
      )}
      </div>
      {cerca.length > 0 && (
        <div className="mt-1.5 text-[11px] text-amber-300 font-semibold space-y-0.5 bg-slate-950/60 rounded-md px-1.5 py-1">
          {cerca.map((f, i) => <div key={i}>⚡ Esperando: {f.label} (falta {f.numeros.join(' o ')})</div>)}
        </div>
      )}
    </div>
  );
}

const LETRAS = ['A', 'B', 'C', 'D'];

// "Carta" agrupada: varios cartones de un mismo combo (grupo) presentados
// juntos como una sola unidad visual, cada cartón identificado por su letra
// (A, B, C, D) en vez de su número físico individual.
function ComboCard({ grupo, color, cartones, onCellClick, showCercaDeGanar, compact = true, respetarBloqueo = false, cartonGanadorId = null, numerosGanadores, legible = false }) {
  const { cardTheme } = useSettings();
  const style = CARD_COLOR_STYLES[color] || DEFAULT_CARD_STYLE;
  const tema = CARD_THEMES[cardTheme] || CARD_THEMES[DEFAULT_CARD_THEME];
  return (
    <div className={`font-carton rounded-2xl border-2 ${style.border} bg-slate-900/60 shadow-glow overflow-hidden`}>
      <div className={`flex items-center justify-between flex-wrap gap-x-2 gap-y-0.5 px-3 py-2 bg-gradient-to-r ${style.mark} ${style.markText}`}>
        <span className="font-black text-sm">🎫 Carta {grupo}</span>
        <span className="text-[11px] font-semibold opacity-90">{color} · {cartones.length} cartones</span>
        {/* Estado de pago: los cartones de una carta se compran y se pagan
            siempre juntos, así que el aviso va acá (una sola vez), no
            repetido en cada cartón individual. */}
        {cartones[0]?.estado === 'vendido' && <span className="text-[11px] font-bold text-amber-200">⏳ Pendiente</span>}
        {cartones[0]?.estado === 'pagado' && (cartones[0]?.es_regalo ? <span className="text-[11px] font-bold text-violet-100">🎁 ¡Regalo!</span> : <span className="text-[11px] font-bold text-emerald-200">✅ Pagado</span>)}
      </div>
      {/* Nombre del tema visual — una sola vez acá (no repetido en cada
          MiniCard de adentro), y solo en la vista grande (no compact). */}
      {!tema.plano && !compact && (
        <div className="flex justify-center pt-2">
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold"
            style={{ background: `${tema.bordeColor}22`, color: tema.bordeColor, border: `1px solid ${tema.bordeColor}66` }}
          >
            <span className="text-sm leading-none">{tema.libre}</span>
            {tema.nombre}
          </span>
        </div>
      )}
      {/* Siempre 2 columnas (mantiene el formato de "carta" reconocible). En
          compact, el piso mínimo va puesto en la COLUMNA del grid (no en el
          hijo): grid-cols-2 de Tailwind fija el mínimo de cada columna en 0,
          así que un min-width en el hijo no lo respeta y los cartones
          terminan superpuestos. Con el mínimo en la columna, si el celular es
          angosto el panel se desliza horizontalmente en vez de superponerse o
          encogerse hasta ser ilegible. Sin compact (vista "apilado", ancho
          completo) no hace falta ningún piso — grid-cols-2 normal alcanza. */}
      {/* Modo legible: un solo cartón ocupa todo el ancho (antes quedaba en
          media tarjeta, con casillas de ~16px), y con varios el piso por
          columna sube de 97px a 150px para que los números se lean. */}
      <div className={`relative ${legible
        ? (cartones.length === 1 ? 'grid grid-cols-1 gap-1 p-2' : `grid ${compact ? 'grid-cols-[repeat(2,minmax(150px,1fr))] gap-2 p-2 overflow-x-auto' : 'grid-cols-2 gap-2 p-2'}`)
        : (compact ? 'grid grid-cols-[repeat(2,minmax(97px,1fr))] gap-1 p-1 overflow-x-auto' : 'grid grid-cols-2 gap-2 p-2')}`}>
        {cartones.map((c, i) => (
          <MiniCard
            key={c.id || i}
            legible={legible}
            carton={c}
            letra={c.letra || LETRAS[i]}
            onCellClick={onCellClick ? (n) => onCellClick(c, n) : undefined}
            showCercaDeGanar={showCercaDeGanar}
            respetarBloqueo={respetarBloqueo}
            resaltado={cartonGanadorId != null && c.id === cartonGanadorId}
            numerosGanadores={cartonGanadorId != null && c.id === cartonGanadorId ? numerosGanadores : undefined}
            compact={compact}
            enCombo
          />
        ))}
        {/* Bola con el número de la carta, justo en la intersección de los 4
            cartones — solo tiene sentido geométrico con exactamente 4 (grilla
            2x2 pareja); con 2 o 3 no hay un centro real que marcar. */}
        {cartones.length === 4 && (
          <div
            className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex items-center justify-center rounded-full font-black text-white shadow-lg ring-2 ring-white/90 bg-gradient-to-br ${style.mark} ${compact ? 'w-6 h-6 text-[11px]' : 'w-10 h-10 text-base'}`}
          >
            {grupo}
          </div>
        )}
      </div>
    </div>
  );
}
// Panel de apoyo con los números 1-75 (B-I-N-G-O). Ya no hay bolillas
// "cantadas" por el sistema — todos los números están siempre disponibles
// para tocar. Tocar uno marca/desmarca ese número en todos los cartones
// propios del sorteo que lo contengan, a la vez.
function NumberBoard75({ marcadosGlobal, cercaGlobal, onToggle, compact = true, horizontal = false }) {
  const cols = { B: [], I: [], N: [], G: [], O: [] };
  for (let n = 1; n <= 75; n++) cols[colLetter(n)].push(n);
  // Versión del admin (PC): una fila por letra (B, I, N, G, O) con sus 15 números en horizontal,
  // grandes y fáciles de tocar. En pantallas chicas los 15 números se parten en varias líneas.
  if (horizontal) {
    return (
      <div className="space-y-2 lg:space-y-3 select-none">
        {Object.entries(cols).map(([letter, nums]) => (
          <div key={letter} className="flex items-stretch gap-2 lg:gap-3">
            <div className={`shrink-0 w-11 sm:w-14 lg:w-20 flex items-center justify-center rounded-xl font-black text-white text-2xl sm:text-3xl lg:text-5xl ${COL_COLORS[letter]}`}>{letter}</div>
            <div className="grid flex-1 min-w-0 gap-1.5 lg:gap-2 grid-cols-5 sm:grid-cols-8 lg:grid-cols-[repeat(15,minmax(0,1fr))]">
              {nums.map((n) => {
                const active = marcadosGlobal.has(n);
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => onToggle && onToggle(n)}
                    title={active ? `Deshacer el ${n}` : `Cantar el ${n}`}
                    className={`min-w-0 overflow-hidden leading-none font-black rounded-xl border-2 transition active:scale-95 h-12 sm:h-14 lg:h-[clamp(3rem,4.3vw,4.75rem)] text-xl sm:text-2xl lg:text-[clamp(1.5rem,2.6vw,2.75rem)] ${
                      active
                        ? `${COL_COLORS[letter]} text-white border-white/80 shadow-lg`
                        : 'bg-slate-700 text-slate-100 border-slate-500 hover:bg-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={`grid grid-cols-5 select-none ${compact ? 'gap-0.5' : 'gap-1'}`}>
      {Object.entries(cols).map(([letter, nums]) => (
        <div key={letter} className={`flex flex-col items-center ${compact ? 'gap-0.5' : 'gap-1'}`}>
          <div className={`w-full text-center font-black text-white rounded ${COL_COLORS[letter]} py-1 overflow-hidden ${compact ? 'text-[10px]' : 'text-xs'}`}>{letter}</div>
          {nums.map((n) => {
            const active = marcadosGlobal.has(n);
            // Un número que a algún cartón le falta para bingo se resalta acá
            // también (no solo dentro del cartón) — solo tiene sentido si
            // todavía no está marcado.
            const esperando = !active && cercaGlobal && cercaGlobal.has(n);
            return (
              <button
                key={n}
                onClick={() => onToggle && onToggle(n)}
                className={`w-full min-w-0 overflow-hidden leading-none font-bold rounded py-1.5 border transition ${compact ? 'text-[10px]' : 'text-sm'} ${
                  active
                    ? 'bg-gradient-to-br from-bingopurple to-fuchsia-500 text-white border-fuchsia-400 font-bold'
                    : esperando
                    ? 'bg-amber-500 text-white border-amber-300 font-black celda-cerca'
                    : 'bg-slate-700 text-slate-200 border-slate-600 hover:bg-slate-600'
                }`}
              >
                {n}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// Tablero del admin para cantar números (1-75): toggle horizontal/vertical (se recuerda
// entre sesiones en este navegador) y botón de pantalla completa, para proyectar en un
// segundo monitor/TV con los números bien grandes mientras el sorteo corre.
// Ventana "Números": todos los números cantados en el orden EXACTO en que salieron (el primero a la izquierda, el último resaltado).
// Se dibuja con su propia capa fija (z-[70]) para que funcione también dentro de la pantalla completa del sorteador.
function NumerosEnOrdenModal({ numerosExtraidos, onClose }) {
  const lista = numerosExtraidos || [];
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.45)' }} onClick={onClose}>
      <div className="relative w-full max-w-md rounded-xl p-4 max-h-[80vh] overflow-y-auto" style={{ background: 'linear-gradient(180deg,#fff2a8,#ffe27a)', border: '4px solid #e8c25a', color: '#8a0000' }} onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="absolute top-2 right-2 w-9 h-9 rounded-full flex items-center justify-center text-lg font-black" style={{ background: 'radial-gradient(circle at 35% 30%, #ffffff, #cfcfcf)', border: '2px solid #bdbdbd', color: '#555' }}>✕</button>
        <h3 className="text-center font-black text-2xl mb-1">Números</h3>
        <div className="text-center text-xs font-bold mb-3" style={{ color: '#7d0000' }}>
          {lista.length ? `${lista.length} cantado${lista.length === 1 ? '' : 's'} de 75 · en orden de salida` : 'Todavía no ha salido ninguno'}
        </div>
        {!!lista.length && (
          <p className="font-black text-xl leading-relaxed" style={{ overflowWrap: 'anywhere' }}>
            {lista.map((n, i) => (
              <span key={`${i}-${n}`}>
                {i === lista.length - 1
                  ? <span className="inline-block rounded-md px-1.5" style={{ background: '#8a0000', color: '#fff3c4' }}>{n}</span>
                  : n}
                {i < lista.length - 1 ? ', ' : ''}
              </span>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}

function TableroCantador({ numerosExtraidos, onToggle, estado, onIniciar, onPausar, onReanudar, onDetener, ocupado, overlay, onPantallaCompleta, bloqueado, onToggleBloqueo, figuras, titulo }) {
  const [vertical, setVertical] = useState(() => { try { return localStorage.getItem('bingo_tablero_vertical') === '1'; } catch (e) { return false; } });
  const [pantallaCompleta, setPantallaCompleta] = useState(false);
  useEffect(() => { try { localStorage.setItem('bingo_tablero_vertical', vertical ? '1' : '0'); } catch (e) {} }, [vertical]);
  // Avisa al panel si está en pantalla completa: ahí los avisos de bingo se dibujan DENTRO de la pantalla completa.
  useEffect(() => {
    if (onPantallaCompleta) onPantallaCompleta(pantallaCompleta);
    return () => { if (onPantallaCompleta) onPantallaCompleta(false); };
  }, [pantallaCompleta]);
  const marcadosGlobal = new Set(numerosExtraidos);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs">
          <button type="button" onClick={() => setVertical(false)} className={`px-2.5 py-1 transition ${!vertical ? 'bg-bingopurple/40 text-violet-100' : 'bg-slate-800/60 text-slate-400 hover:text-slate-200'}`}>▭ Horizontal</button>
          <button type="button" onClick={() => setVertical(true)} className={`px-2.5 py-1 transition ${vertical ? 'bg-bingopurple/40 text-violet-100' : 'bg-slate-800/60 text-slate-400 hover:text-slate-200'}`}>▯ Vertical</button>
        </div>
        <button type="button" onClick={() => setPantallaCompleta(true)} className="text-xs px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-800/60 text-slate-300 hover:text-slate-100 hover:border-slate-600 transition">⛶ Pantalla completa</button>
      </div>
      <NumberBoard75 marcadosGlobal={marcadosGlobal} onToggle={onToggle} horizontal={!vertical} />
      {pantallaCompleta && (
        <TableroPantallaCompleta
          numerosExtraidos={numerosExtraidos}
          onToggle={onToggle}
          onClose={() => setPantallaCompleta(false)}
          estado={estado}
          onIniciar={onIniciar}
          onPausar={onPausar}
          onReanudar={onReanudar}
          onDetener={onDetener}
          ocupado={ocupado}
          overlay={overlay}
          bloqueado={bloqueado}
          onToggleBloqueo={onToggleBloqueo}
          figuras={figuras}
          titulo={titulo}
        />
      )}
    </div>
  );
}

// Vista de pantalla completa del sorteador (estilo "Bingo 75"): a la izquierda el título, la última bolilla,
// ▶/⏸ y ⏹ del sorteador automático y las figuras en juego (pequeñas, para que entren todas); a la derecha las
// 75 bolillas en 5 columnas B-I-N-G-O que se reparten todo el alto de la pantalla. Bolilla blanca con aro de
// color = sin salir; bolilla de color llena = ya cantada.
// El navegador, en pantalla completa, solo muestra ESTE elemento y lo de adentro: por eso los avisos de
// bingo / ¿cerrar figura? / invalidar llegan en `overlay` y se dibujan acá dentro (z-40/50/60 por encima
// del tablero); si se dibujaran afuera quedarían invisibles.
const SORT_COL = {
  B: { base: '#1fb8dc', dark: '#0b7f9c', num: '#0b7f9c', lleno: '#ffffff' },
  I: { base: '#e0262f', dark: '#9c0f16', num: '#b81a22', lleno: '#ffffff' },
  N: { base: '#8d8d8d', dark: '#5e5e5e', num: '#6b6b6b', lleno: '#ffffff' },
  G: { base: '#1fae45', dark: '#0d7a29', num: '#0e8a2d', lleno: '#ffffff' },
  O: { base: '#f0cf1c', dark: '#b79a05', num: '#8a7403', lleno: '#4a3a00' },
};

const SORT_MORADO = { base: '#9b2fc0', dark: '#5e1675' };

function BolaSorteador({ n, cantada, ultima, onClick, tam }) {
  const c = SORT_COL[colLetter(n)];
  const lado = tam || 'min(100cqw, 100cqh)';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${n}${cantada ? ' (cantado)' : ''}`}
      className={`rounded-full flex items-center justify-center font-black leading-none select-none ${onClick ? 'active:scale-95' : 'cursor-default'}`}
      style={{
        width: lado, height: lado, fontSize: `calc(${lado} * 0.46)`,
        color: cantada ? '#ffffff' : c.num,
        border: `max(2px, calc(${lado} * 0.07)) solid ${cantada ? SORT_MORADO.dark : c.base}`,
        background: cantada
          ? `radial-gradient(circle at 35% 28%, rgba(255,255,255,.75) 0, rgba(255,255,255,0) 34%), radial-gradient(circle at 50% 50%, ${SORT_MORADO.base} 52%, ${SORT_MORADO.dark} 100%)`
          : 'radial-gradient(circle at 35% 28%, #ffffff 0, #ffffff 32%, #ececec 62%, #c9c9c9 100%)',
        boxShadow: ultima ? `0 0 0 3px #fff, 0 0 16px 5px ${SORT_MORADO.base}` : '0 2px 3px rgba(0,0,0,.35)',
        textShadow: cantada ? '0 1px 1px rgba(0,0,0,.45)' : 'none',
      }}
    >
      {n}
    </button>
  );
}

function FiguraMini({ f, celda }) {
  const mask = f.preview;
  return (
    <div className="flex flex-col items-center" style={{ width: celda * 5 + 8 }}>
      <div className="grid grid-cols-5 gap-px p-px rounded-sm" style={{ background: '#17a4c9' }}>
        {(mask || []).map((row, r) => row.map((v, c) => (
          <div key={r + '-' + c} style={{ width: celda, height: celda, background: v ? 'linear-gradient(135deg,#ffd23a,#e29a00)' : '#ffffff' }} />
        )))}
      </div>
      <div className="text-center leading-none mt-0.5 font-bold truncate w-full" style={{ fontSize: Math.max(7, celda + 2), color: '#fde68a' }}>{f.label}</div>
    </div>
  );
}

// Hora en vivo (se actualiza cada segundo) para la vista de pantalla completa.
function RelojVivo({ className, style }) {
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className={className} style={style}>{ahora.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}</span>;
}

function TableroPantallaCompleta({ numerosExtraidos, onToggle, onClose, estado, onIniciar, onPausar, onReanudar, onDetener, ocupado, overlay, bloqueado, onToggleBloqueo, figuras, titulo }) {
  const marcados = new Set(numerosExtraidos);
  const bolaActual = numerosExtraidos.length ? numerosExtraidos[numerosExtraidos.length - 1] : null;
  const [verNumeros, setVerNumeros] = useState(false);
  const elRef = useRef(null);
  useEffect(() => {
    const el = elRef.current;
    if (el && el.requestFullscreen) el.requestFullscreen().catch(() => {});
    return () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    // Esc en pantalla completa real solo la cierra (no llega el keydown): se cierra también la vista.
    const onFs = () => { if (!document.fullscreenElement) onClose(); };
    document.addEventListener('fullscreenchange', onFs);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs); };
  }, [onClose]);

  const enJuego = (figuras || []).filter((f) => !f.cerrada && !f.bloqueada && f.preview);
  const celda = enJuego.length <= 2 ? 11 : enJuego.length <= 4 ? 8 : enJuego.length <= 6 ? 6 : 5;
  const ROJO = '#a80000';
  const caja = { background: ROJO, borderRadius: 10, border: '2px solid #7d0000' };
  const corriendo = estado === 'corriendo';

  return (
    <div ref={elRef} className="fixed inset-0 z-30 flex justify-center overflow-hidden" style={{ background: '#fbe98f' }}>
      <div className="flex flex-row w-full h-full max-w-[860px] p-1.5 gap-1.5" style={{ borderLeft: `5px solid ${ROJO}`, borderRight: `5px solid ${ROJO}` }}>
        {/* Izquierda: título, última bolilla, controles y figuras */}
        <div className="w-[46%] min-w-[150px] max-w-[330px] shrink-0 flex flex-col gap-1.5 overflow-y-auto">
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} aria-label="Salir" className="w-10 h-10 rounded-full flex items-center justify-center text-xl font-black text-white shrink-0" style={{ background: 'radial-gradient(circle at 35% 30%, #9a9a9a, #4a4a4a)', border: '2px solid #2d2d2d' }}>←</button>
            <div className="font-black leading-tight" style={{ color: ROJO, fontSize: 'clamp(15px, 4.2vw, 26px)' }}>Bingo 75</div>
          </div>
          <div className="text-center font-black tabular-nums rounded-lg py-0.5" style={{ color: '#fde68a', background: '#7d0000', fontSize: 'clamp(13px, 3.6vw, 20px)' }}>🕒 <RelojVivo /></div>

          {bolaActual != null ? (
            <div className="text-center">
              <div className="mx-auto rounded-full flex items-center justify-center font-black leading-none"
                style={{
                  width: 'clamp(96px, 26vw, 150px)', height: 'clamp(96px, 26vw, 150px)', fontSize: 'clamp(40px, 11vw, 66px)',
                  color: SORT_COL[colLetter(bolaActual)].num,
                  border: `clamp(8px, 2.4vw, 14px) solid ${SORT_COL[colLetter(bolaActual)].base}`,
                  background: 'radial-gradient(circle at 35% 28%, #ffffff 0, #ffffff 40%, #ececec 70%, #c9c9c9 100%)',
                  boxShadow: '0 0 0 4px #fff, 0 4px 10px rgba(0,0,0,.4)',
                }}>
                {bolaActual}
              </div>
              <div className="font-black mt-1" style={{ color: ROJO, fontSize: 'clamp(11px, 3.2vw, 16px)' }}>BOLA: {numerosExtraidos.length} / 75</div>
            </div>
          ) : (
            <div style={caja} className="px-2 py-3 text-center">
              <div className="font-black italic leading-none" style={{ color: '#ffd23a', fontSize: 'clamp(20px, 6vw, 38px)' }}>BINGO</div>
              <div className="text-white/80 truncate" style={{ fontSize: 'clamp(9px, 2.4vw, 12px)' }}>{titulo}</div>
              <div className="text-[10px] text-yellow-200 mt-1">Sin bolillas todavía</div>
            </div>
          )}

          <div style={caja} className="px-1.5 py-1.5 flex flex-wrap items-center gap-1.5 min-h-[44px]">
            {numerosExtraidos.length > 1 ? (
              numerosExtraidos.slice(0, -1).slice(-8).reverse().map((n) => (
                <BolaSorteador key={n} n={n} cantada={false} ultima={false} tam="clamp(30px, 8.6vw, 40px)" />
              ))
            ) : (
              <span className="text-yellow-100/80 text-[10px] px-1">Aquí aparecen las bolillas anteriores</span>
            )}
          </div>

          <button type="button" onClick={() => setVerNumeros(true)} className="rounded-lg font-black py-2 px-2 active:scale-95 transition" style={{ background: ROJO, color: '#fff3c4', border: '2px solid #7d0000', fontSize: 'clamp(13px, 3.6vw, 18px)' }}>
            Ver números
          </button>

          {estado != null && (
            <div className="flex gap-1.5">
              <div style={caja} className="flex-1 p-1.5">
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={corriendo ? onPausar : estado === 'pausado' ? onReanudar : onIniciar}
                  aria-label={corriendo ? 'Pausar' : estado === 'pausado' ? 'Reanudar' : 'Iniciar'}
                  className="w-full flex items-center justify-center rounded-lg disabled:opacity-50 active:scale-95 transition"
                  style={{ height: 'clamp(54px, 15vw, 84px)' }}
                >
                  <svg viewBox="0 0 24 24" width="80%" height="80%">
                    <defs><linearGradient id="oroSorteador" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff07a" /><stop offset="1" stopColor="#e39a00" /></linearGradient></defs>
                    {corriendo ? (
                      <>
                        <rect x="4.5" y="3" width="6" height="18" rx="1.5" fill="url(#oroSorteador)" stroke="#a86a00" strokeWidth="0.7" />
                        <rect x="13.5" y="3" width="6" height="18" rx="1.5" fill="url(#oroSorteador)" stroke="#a86a00" strokeWidth="0.7" />
                      </>
                    ) : (
                      <path d="M6 2.5 L21 12 L6 21.5 Z" fill="url(#oroSorteador)" stroke="#a86a00" strokeWidth="0.7" strokeLinejoin="round" />
                    )}
                  </svg>
                </button>
              </div>
              <div style={caja} className="flex-1 p-1.5">
                <button
                  type="button"
                  disabled={ocupado || estado === 'apagado'}
                  onClick={onDetener}
                  aria-label="Detener"
                  className="w-full flex items-center justify-center rounded-lg disabled:opacity-100 active:scale-95 transition"
                  style={{ height: 'clamp(54px, 15vw, 84px)' }}
                >
                  <svg viewBox="0 0 24 24" width="72%" height="72%">
                    <defs>
                      <linearGradient id="oroStop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff07a" /><stop offset="1" stopColor="#e39a00" /></linearGradient>
                      <linearGradient id="grisStop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d0d0d0" /><stop offset="1" stopColor="#7d7d7d" /></linearGradient>
                    </defs>
                    <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" fill={estado === 'apagado' ? 'url(#grisStop)' : 'url(#oroStop)'} stroke={estado === 'apagado' ? '#555' : '#a86a00'} strokeWidth="0.7" />
                  </svg>
                </button>
              </div>
            </div>
          )}

          <div style={caja} className="px-1.5 py-1.5">
            <div className="text-center font-black text-white mb-1" style={{ fontSize: 'clamp(9px, 2.6vw, 12px)' }}>Figuras en juego</div>
            {enJuego.length ? (
              <div className="flex flex-wrap justify-center gap-x-1.5 gap-y-1">
                {enJuego.map((f) => <FiguraMini key={f.patron} f={f} celda={celda} />)}
              </div>
            ) : (
              <div className="text-center text-[10px] text-yellow-100/80">Sin figuras en juego</div>
            )}
          </div>

          {onToggleBloqueo && (
            <button type="button" onClick={onToggleBloqueo} className="rounded-lg text-xs font-bold py-1.5 px-2" style={{ background: bloqueado ? '#7d0000' : '#fff3c4', color: bloqueado ? '#ffe9a8' : '#7d0000', border: '2px solid #7d0000' }}>
              {bloqueado ? '🔓 Desbloquear panel' : '🔒 Bloquear panel'}
            </button>
          )}
          {bloqueado && <div className="text-[10px] text-center font-bold" style={{ color: ROJO }}>Panel bloqueado: solo canta el sorteador automático</div>}
        </div>

        {/* Derecha: tablero 1-75 a todo lo alto */}
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <div className="grid grid-cols-5 gap-1 shrink-0">
            {['B', 'I', 'N', 'G', 'O'].map((l) => {
              const c = SORT_COL[l];
              return (
                <div key={l} className="rounded-md text-center font-black py-0.5" style={{ background: l === 'N' ? 'linear-gradient(180deg,#f4f4f4,#bdbdbd)' : `linear-gradient(180deg,${c.base},${c.dark})`, color: l === 'N' ? '#555' : l === 'O' ? '#4a3a00' : '#fff', fontSize: 'clamp(18px, 6vw, 34px)', lineHeight: 1.1, textShadow: l === 'N' || l === 'O' ? 'none' : '0 1px 2px rgba(0,0,0,.4)' }}>{l}</div>
              );
            })}
          </div>
          <div className="flex-1 min-h-0 grid grid-cols-5 gap-1 px-1 py-1 rounded-xl" style={{ background: 'linear-gradient(180deg,#e8c25a,#d9ad3b)', border: `3px solid ${ROJO}` }}>
            {[0, 1, 2, 3, 4].map((col) => (
              <div key={col} className="min-h-0 min-w-0 grid" style={{ gridTemplateRows: 'repeat(15, minmax(0, 1fr))' }}>
                {Array.from({ length: 15 }, (_, k) => col * 15 + k + 1).map((n) => (
                  <div key={n} className="flex items-center justify-center min-h-0 min-w-0" style={{ containerType: 'size' }}>
                    <BolaSorteador n={n} cantada={marcados.has(n)} ultima={n === bolaActual} onClick={onToggle ? () => onToggle(n) : undefined} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      {overlay}
      {verNumeros && <NumerosEnOrdenModal numerosExtraidos={numerosExtraidos} onClose={() => setVerNumeros(false)} />}
    </div>
  );
}

// Bola grande con el último número cantado (el que el admin va sacando del
// bombo a mano). Se muestra igual en el panel del admin (que la controla
// tocando el NumberBoard75 de al lado) y en la sala del jugador (solo
// lectura, se actualiza sola por socket) — mismo `numerosExtraidos` en
// ambos lados, viene de sorteo.numerosExtraidos (ver computeStats).
// `onBolaClick` (opcional, solo lo pasa el jugador, no el admin): tocar la
// bola grande marca/desmarca ese número en el panel de apoyo (y en todos los
// cartones propios que lo tengan) — mismo efecto que tocarlo directo en el
// NumberBoard75 de abajo, así no hace falta buscarlo en la grilla. `marcado`
// dice si ese número YA está marcado, para el ✓ y que quede claro qué toca.
function BolaActual({ numerosExtraidos, onBolaClick, marcadosGlobal }) {
  const ultimo = numerosExtraidos.length ? numerosExtraidos[numerosExtraidos.length - 1] : null;
  const marcado = ultimo != null && marcadosGlobal && marcadosGlobal.has(ultimo);
  const clickable = ultimo != null && !!onBolaClick;
  const BolaTag = clickable ? 'button' : 'div';
  return (
    <div className="flex flex-col items-center">
      {ultimo != null ? (
        <BolaTag
          key={ultimo}
          type={clickable ? 'button' : undefined}
          onClick={clickable ? () => onBolaClick(ultimo) : undefined}
          className={`relative bingo-ball pop-in w-24 h-24 rounded-full flex flex-col items-center justify-center font-black text-white ${COL_COLORS[colLetter(ultimo)]} ${clickable ? 'cursor-pointer active:scale-95 transition' : ''}`}
        >
          <span className="text-xs leading-none opacity-90">{colLetter(ultimo)}</span>
          <span className="text-3xl leading-none">{ultimo}</span>
          {marcado && (
            <span className="absolute -top-1 -right-1 bg-fuchsia-500 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs border-2 border-slate-900">✓</span>
          )}
        </BolaTag>
      ) : (
        <div className="w-24 h-24 rounded-full flex items-center justify-center font-bold text-slate-500 border-2 border-dashed border-slate-600 text-xs text-center px-2 leading-tight">
          Esperando el primer número...
        </div>
      )}
      <span className="text-xs text-slate-400 mt-1.5">
        {numerosExtraidos.length} cantados de 75{clickable ? ' · toca la bola para marcarla' : ''}
      </span>
    </div>
  );
}

// Historial de bolitas chicas en orden real de salida (cronológico, la
// primera cantada a la izquierda) — todas las cantadas antes de la última
// (que muestra BolaActual). Antes usaban scroll horizontal: con muchos
// números cantados había que scrollear para encontrar uno, y daba la
// sensación de que algunos "desaparecían" o no se reflejaban. Ahora
// envuelven en vez de scrollear, así ninguno queda fuera de vista sin
// importar cuántos se hayan cantado.
function HistorialBolas({ numerosExtraidos }) {
  const historial = numerosExtraidos.length > 1 ? numerosExtraidos.slice(0, -1) : [];
  if (!historial.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 max-w-full pb-1 px-1 justify-center">
      {historial.map((n) => (
        <div key={n} className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white ${COL_COLORS[colLetter(n)]}`}>
          {n}
        </div>
      ))}
    </div>
  );
}

// Combina bola grande + historial — se usa donde van juntas (panel del
// admin). En la sala del jugador van separadas: ver UserJugar (la bola se
// movió adentro del Panel de apoyo, el historial se quedó en su tarjeta).
function LlamadorBolas({ numerosExtraidos, onBolaClick, marcadosGlobal }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <BolaActual numerosExtraidos={numerosExtraidos} onBolaClick={onBolaClick} marcadosGlobal={marcadosGlobal} />
      <HistorialBolas numerosExtraidos={numerosExtraidos} />
    </div>
  );
}

// Colores reales (hex) de cada color de cartón, para dibujar la descarga en
// <canvas> (los estilos normales del cartón usan clases Tailwind, que no
// sirven dentro de un canvas).
const COLOR_HEX = Object.fromEntries(Object.entries(CARD_MARK_HEX).map(([k, v]) => [k, v[0]]));

// Dibuja UN cartón (con el tema visual del sistema y las marcas que ya tiene) dentro de un <canvas>, en (x0,y0).
// Es la misma apariencia que se ve en pantalla: encabezado B-I-N-G-O de colores, casillas del tema, fondo y borde del
// tema, "bolita" del color del sorteo en los números marcados y el símbolo del tema en la casilla LIBRE.
const MEDIDAS_CARTON_PNG = { cell: 84, gap: 8, pad: 22, borde: 6, insignia: 52, letras: 50 };
function medidasCartonPNG() {
  const m = MEDIDAS_CARTON_PNG;
  const w = m.pad * 2 + 5 * m.cell + 4 * m.gap;
  const h = m.pad + m.insignia + 10 + m.letras + 8 + 5 * m.cell + 4 * m.gap + m.pad;
  return { w, h };
}
function rectRedondeado(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function cargarImagenCanvas(uri) {
  return new Promise((ok) => {
    if (!uri) { ok(null); return; }
    const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = uri;
  });
}

function dibujarLogoEnCasilla(ctx, logoImg, x, y, cell, formaFn) {
  if (!logoImg) return false;
  const iw = logoImg.naturalWidth || logoImg.width || 0;
  const ih = logoImg.naturalHeight || logoImg.height || 0;
  if (!iw || !ih) return false;
  const lado = Math.min(iw, ih);
  const sx = (iw - lado) / 2;
  const sy = (ih - lado) / 2;
  ctx.save();
  formaFn();
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, cell, cell);
  ctx.drawImage(logoImg, sx, sy, lado, lado, x, y, cell, cell);
  ctx.restore();
  return true;
}
function cargarLogoParaCanvas(urlOpcional) {
  const src = urlOpcional || (typeof window !== 'undefined' && window.__BINGO_LOGO_URL__) || '/logo.png';
  const cargar = (u) => new Promise((ok) => {
    if (!u) { ok(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = u;
  });
  return cargar(src).then((img) => img || (src !== '/logo.png' ? cargar('/logo.png') : null));
}
function dibujarCartonTematico(ctx, carton, letra, x0, y0, T) {
  const m = MEDIDAS_CARTON_PNG;
  const { w, h } = medidasCartonPNG();
  const tema = T.tema; const plano = !!tema.plano;
  const cols = ['B', 'I', 'N', 'G', 'O'];
  const marcados = new Set(carton.marcados || []);
  const hexMarca = CARD_MARK_HEX[carton.color] || CARD_MARK_HEX_DEFECTO;
  const [ma, mb] = hexMarca.map(parsearColor);
  const medio = { r: Math.round((ma.r + mb.r) / 2), g: Math.round((ma.g + mb.g) / 2), b: Math.round((ma.b + mb.b) / 2), a: 1 };
  const textoMarca = textoLegibleSobre([ma, mb, medio], null).color;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  // fondo y borde del cartón
  rectRedondeado(ctx, x0, y0, w, h, 30);
  if (plano) {
    ctx.fillStyle = '#1e293b'; ctx.fill();
  } else {
    const colores = tema.cartonFondo && tema.cartonFondo.length ? tema.cartonFondo.slice() : ['#1e293b'];
    if (colores.length === 1 && esCasiBlanco(colores[0])) { colores[0] = mezclarColor('#ffffff', tema.bordeColor, 0.22); colores.push(mezclarColor('#ffffff', tema.headerColores[0], 0.16)); }
    const gr = ctx.createLinearGradient(x0, y0, x0 + w, y0 + h);
    colores.forEach((c, i) => gr.addColorStop(colores.length === 1 ? 0 : i / (colores.length - 1), c));
    ctx.fillStyle = gr; ctx.fill();
    if (T.imagenFondo) { ctx.save(); rectRedondeado(ctx, x0, y0, w, h, 30); ctx.clip(); ctx.drawImage(T.imagenFondo, x0, y0, w, h); ctx.restore(); }
  }
  rectRedondeado(ctx, x0 + m.borde / 2, y0 + m.borde / 2, w - m.borde, h - m.borde, 28);
  ctx.lineWidth = m.borde; ctx.strokeStyle = plano ? hexMarca[0] : tema.bordeColor; ctx.stroke();

  // insignia: letra (combo) o número del cartón
  const yIns = y0 + m.pad + m.insignia / 2;
  const gIns = ctx.createLinearGradient(x0, yIns, x0 + w, yIns); gIns.addColorStop(0, hexMarca[0]); gIns.addColorStop(1, hexMarca[1]);
  if (letra) {
    ctx.beginPath(); ctx.arc(x0 + w / 2, yIns, m.insignia / 2 - 4, 0, Math.PI * 2); ctx.fillStyle = gIns; ctx.fill();
    ctx.fillStyle = textoMarca; ctx.font = '800 30px ' + T.fuente; ctx.fillText(letra, x0 + w / 2, yIns + 1);
  } else {
    const txt = '#' + carton.numero + (carton.estado === 'pagado' ? ' ✅' : '');
    ctx.font = '800 30px ' + T.fuente;
    const tw = ctx.measureText(txt).width + 44;
    rectRedondeado(ctx, x0 + w / 2 - tw / 2, yIns - 21, tw, 42, 21); ctx.fillStyle = gIns; ctx.fill();
    ctx.fillStyle = textoMarca; ctx.fillText(txt, x0 + w / 2, yIns + 1);
  }

  // B-I-N-G-O
  const yLet = y0 + m.pad + m.insignia + 10;
  cols.forEach((c, i) => {
    const x = x0 + m.pad + i * (m.cell + m.gap);
    if (plano) {
      ctx.fillStyle = '#a78bfa'; ctx.font = '800 32px ' + T.fuente; ctx.fillText(c, x + m.cell / 2, yLet + m.letras / 2);
    } else {
      const fondo = tema.headerColores[i];
      const txtPref = Array.isArray(tema.headerTexto) ? tema.headerTexto[i] : tema.headerTexto;
      rectRedondeado(ctx, x, yLet, m.cell, m.letras, 12); ctx.fillStyle = fondo; ctx.fill();
      ctx.fillStyle = textoLegibleSobre([parsearColor(fondo)], parsearColor(txtPref)).color;
      ctx.font = '900 32px ' + T.fuente; ctx.fillText(c, x + m.cell / 2, yLet + m.letras / 2 + 1);
    }
  });

  // casillas
  const yGrid = yLet + m.letras + 8;
  const redondo = !plano && T.forma !== 'cuadrado';
  carton.grid.forEach((row, r) => row.forEach((val, c) => {
    const x = x0 + m.pad + c * (m.cell + m.gap); const y = yGrid + r * (m.cell + m.gap);
    const cx = x + m.cell / 2; const cy = y + m.cell / 2;
    const marcada = val !== null && marcados.has(val);
    const bolita = (marcada || val === null) && redondo;
    const forma = () => { if (bolita) { ctx.beginPath(); ctx.arc(cx, cy, m.cell / 2 - 1, 0, Math.PI * 2); } else rectRedondeado(ctx, x, y, m.cell, m.cell, plano ? 8 : 14); };
    if (val === null) {
      ctx.save();
      if (dibujarLogoEnCasilla(ctx, T.logoImg, x, y, m.cell, forma)) {
        forma(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke();
      } else if (plano) {
        forma(); ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.fillStyle = '#cbd5e1'; ctx.font = '800 20px ' + T.fuente; ctx.fillText('LIBRE', cx, cy);
      } else {
        forma();
        const gl = ctx.createLinearGradient(x, y, x + m.cell, y + m.cell); gl.addColorStop(0, tema.headerColores[0]); gl.addColorStop(1, tema.bordeColor);
        ctx.fillStyle = gl; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.font = '700 ' + Math.round(m.cell * 0.5) + 'px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; ctx.fillText(tema.libre || '★', cx, cy + 2);
      }
      ctx.restore();
    } else if (marcada) {
      forma();
      const gm = ctx.createLinearGradient(x, y, x + m.cell, y + m.cell); gm.addColorStop(0, hexMarca[0]); gm.addColorStop(1, hexMarca[1]);
      ctx.fillStyle = gm; ctx.fill(); ctx.lineWidth = plano ? 0 : 3; if (!plano) { ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.stroke(); }
      ctx.fillStyle = textoMarca; ctx.font = '900 ' + Math.round(m.cell * 0.52) + 'px ' + T.fuente; ctx.fillText(String(val), cx, cy + 2);
    } else {
      forma();
      if (plano) { ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.fillStyle = '#cbd5e1'; }
      else {
        ctx.fillStyle = tema.numeroFondo; ctx.fill();
        const fondoNum = parsearColor(tema.numeroFondo);
        ctx.fillStyle = fondoNum ? textoLegibleSobre([fondoNum], parsearColor(tema.numeroTexto)).color : tema.numeroTexto;
      }
      ctx.font = '700 ' + Math.round(m.cell * 0.5) + 'px ' + T.fuente; ctx.fillText(String(val), cx, cy + 2);
    }
  }));
  return { w, h };
}

// Descarga la carta completa como UNA sola imagen: si es un combo, dibuja todos sus cartones juntos (no se separan);
// si es un solo cartón, esa carta es justamente ese cartón. Sale con el tema del sistema y con las marcas que tenga
// puestas cada cartón (carton.marcados). opciones: { temaId, forma, dueno }.
async function generarCartaCanvas(cartones, grupo, sorteoColor, opciones = {}) {
  const LETRAS = ['A', 'B', 'C', 'D'];
  try { await Promise.all([document.fonts.load('800 30px Rajdhani'), document.fonts.load('600 30px Rajdhani')]); } catch (e) { /* letra por defecto */ }
  const tema = CARD_THEMES[opciones.temaId] || CARD_THEMES[DEFAULT_CARD_THEME];
  const T = { tema, forma: opciones.forma, fuente: 'Rajdhani, "Segoe UI", sans-serif', imagenFondo: tema.plano ? null : await cargarImagenCanvas(tema.cartonImagen), logoImg: await cargarLogoParaCanvas(opciones.logoUrl) };
  const { w: cardW, h: cardH } = medidasCartonPNG();
  const gap = 26; const margen = 30;
  const tituloH = (grupo != null ? 64 : 0) + (opciones.dueno ? 44 : 0);
  const cols = cartones.length >= 3 ? 2 : cartones.length;
  const rows = Math.ceil(cartones.length / cols);

  const canvas = document.createElement('canvas');
  canvas.width = cols * cardW + (cols - 1) * gap + margen * 2;
  canvas.height = tituloH + rows * cardH + (rows - 1) * gap + margen * 2;
  const ctx = canvas.getContext('2d');
  const fondo = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  fondo.addColorStop(0, '#0c0824'); fondo.addColorStop(1, '#1d1558');
  ctx.fillStyle = fondo; ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let yTit = margen;
  if (grupo != null) {
    ctx.fillStyle = '#ffffff'; ctx.font = '800 40px ' + T.fuente;
    ctx.fillText('Carta ' + grupo + (sorteoColor ? ' · ' + sorteoColor : ''), canvas.width / 2, yTit + 28);
    yTit += 64;
  }
  if (opciones.dueno) {
    ctx.fillStyle = '#c3b8ff'; ctx.font = '700 28px ' + T.fuente;
    ctx.fillText(String(opciones.dueno), canvas.width / 2, yTit + 16);
  }
  cartones.forEach((c, i) => {
    const col = i % cols; const row = Math.floor(i / cols);
    const x = margen + col * (cardW + gap);
    const y = margen + tituloH + row * (cardH + gap);
    // Cartón suelto (sin combo): se identifica por su número, no por la letra "A".
    dibujarCartonTematico(ctx, c, cartones.length === 1 ? undefined : (c.letra || LETRAS[i]), x, y, T);
  });

  return canvas;
}

async function descargarCartaPNG(cartones, grupo, sorteoColor, opciones = {}) {
  const canvas = await generarCartaCanvas(cartones, grupo, sorteoColor, opciones);
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = grupo != null ? `carta-${grupo}.png` : `carton-${cartones[0].numero}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

async function copiarCartaPNG(cartones, grupo, sorteoColor, opciones = {}) {
  if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || typeof ClipboardItem === 'undefined') {
    throw new Error('Este navegador no deja copiar la imagen; usa "Descargar".');
  }
  const blobPromise = generarCartaCanvas(cartones, grupo, sorteoColor, opciones).then(
    (canvas) => new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo generar la imagen'))), 'image/png'))
  );
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
  } catch (e) {
    // Fallback para navegadores que no aceptan Promise dentro de ClipboardItem
    const blob = await blobPromise;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  }
}

// Consulta pública de una carta/cartón: cualquiera que sepa el número puede
// verla y descargarla, sin login ni datos personales. Si el sorteo vende por
// combo, se busca por número de carta y se muestra/descarga completa (todos
// sus cartones juntos, sin separarlos).
// Pill con el ícono + nombre del tema visual activo (ver CARD_THEMES) — se
// muestra junto al resultado de una consulta para que el jugador sepa qué
// tema está puesto, sin tener que adivinarlo solo por los colores del
// cartón. "ninguno" (el clásico sin tema) no muestra nada: no hay tema que anunciar.
function TemaBadge({ temaId }) {
  const tema = CARD_THEMES[temaId];
  if (!tema || tema.plano) return null;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition duration-300 hover:scale-105 hover:shadow-[0_0_12px_var(--tema-glow)]"
      style={{
        borderColor: tema.bordeColor,
        color: tema.bordeColor,
        backgroundColor: `${tema.bordeColor}1a`,
        '--tema-glow': tema.bordeColor,
      }}
      title={`Tema visual: ${tema.nombre}`}
    >
      <span className="text-sm">{tema.libre}</span>
      Tema: {tema.nombre}
    </span>
  );
}

// Figuras del sorteo (las que se juegan): mini-matriz + nombre + estado. Las cerradas o todavía bloqueadas se ven atenuadas.
// `fila` = una sola línea con scroll horizontal (barra del modo Jugar); si no, se acomodan en varias.
function FigurasEnJuego({ figuras, fila = false, tam = 9, plegado = false, onToggle }) {
  if (!figuras || !figuras.length) return null;
  return (
    <div style={fila ? { marginTop: 8 } : { marginBottom: 12 }}>
      <div onClick={onToggle} style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.12em', textAlign: 'center', marginBottom: 4, color: '#b5acf0', cursor: onToggle ? 'pointer' : undefined, userSelect: 'none' }}>
        Figuras que se juegan {onToggle ? (plegado ? '▾' : '▴') : ''}
      </div>
      {!plegado && (
        <div style={{ display: 'flex', gap: 8, ...(fila ? { overflowX: 'auto', paddingBottom: 4 } : { flexWrap: 'wrap', justifyContent: 'center' }) }}>
          {figuras.map((f) => {
            const activa = !f.cerrada && !f.bloqueada;
            return (
              <div key={f.patron} style={{
                flex: '0 0 auto', display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px', borderRadius: 10,
                border: '1px solid ' + (activa ? 'rgba(139,155,255,.75)' : 'rgba(148,163,184,.35)'),
                background: activa ? 'rgba(99,102,241,.18)' : 'rgba(148,163,184,.08)', opacity: activa ? 1 : 0.55,
              }}>
                {f.preview && <PatternGrid mask={f.preview} size={tam} />}
                <div style={{ fontSize: 11, lineHeight: 1.15, fontWeight: 700, color: '#ece9ff' }}>
                  {f.label}
                  <div style={{ fontWeight: 500, fontSize: 10, opacity: 0.85 }}>
                    {f.cerrada ? '🔒 cerrada' : f.bloqueada ? '⏳ después' : f.ganada ? '✅ con ganador' : '🎯 en juego'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Jugar: pantalla completa para marcar los números TOCANDO el cartón (tócalo otra vez para quitar la marca).
// Las marcas son solo del jugador y quedan guardadas en este dispositivo (no se envían a ningún servidor).
function JugarCartonesOverlay({ cartones, sorteoId, figuras, onCerrar, dueno }) {
  const clave = 'bingo_marcas_' + sorteoId;
  const [verFiguras, setVerFiguras] = useState(true);
  const { whatsappLink } = useSettings(); // link del grupo (Configuración); sin link, no se muestra el botón
  const [marcas, setMarcas] = useState(() => { try { return JSON.parse(localStorage.getItem(clave) || '{}') || {}; } catch (e) { return {}; } });
  const historial = useRef([]);
  useEffect(() => {
    const previo = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previo; };
  }, []);
  function guardar(sig) {
    setMarcas(sig);
    try { localStorage.setItem(clave, JSON.stringify(sig)); } catch (e) { /* sin almacenamiento: las marcas duran mientras esté abierto */ }
  }
  // Al marcar un número se marca en TODOS los cartones que lo tienen (y al quitarlo, se quita de todos): el estado nuevo lo decide el cartón tocado.
  function tocar(carton, n) {
    const estaba = (marcas[carton.id] || []).includes(n);
    const ids = cartones.filter((c) => c.id === carton.id || (c.grid || []).some((fila) => fila.includes(n))).map((c) => c.id);
    historial.current.push({ ids, n, estaba });
    const sig = { ...marcas };
    ids.forEach((id) => {
      const act = sig[id] || [];
      sig[id] = estaba ? act.filter((x) => x !== n) : (act.includes(n) ? act : [...act, n]);
    });
    guardar(sig);
  }
  function deshacer() {
    const u = historial.current.pop();
    if (!u) return;
    const sig = { ...marcas };
    u.ids.forEach((id) => {
      const act = sig[id] || [];
      sig[id] = u.estaba ? (act.includes(u.n) ? act : [...act, u.n]) : act.filter((x) => x !== u.n);
    });
    guardar(sig);
  }
  function reiniciar() {
    if (!confirm('¿Borrar TODAS las marcas de tus cartones?')) return;
    historial.current = [];
    const sig = { ...marcas };
    cartones.forEach((c) => { delete sig[c.id]; });
    guardar(sig);
  }
  const conMarcas = cartones.map((c) => ({ ...c, marcados: marcas[c.id] || [] }));
  const grupos = [...new Set(conMarcas.map((c) => c.grupo ?? 'n' + c.numero))];
  const total = conMarcas.reduce((n, c) => n + c.marcados.length, 0);
  const btn = { padding: '6px 10px', borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: 'pointer', border: '1px solid #4d4592', background: '#1b1747', color: '#f6f4ff' };
  return ReactDOM.createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: '#080620', color: '#f6f4ff', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 5, background: 'rgba(8,6,32,0.96)', borderBottom: '1px solid #2e2a68', padding: '8px 10px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={onCerrar} style={btn}>✕ Cerrar</button>
        <div style={{ flex: 1, minWidth: 0, fontWeight: 900, fontFamily: 'Orbitron, sans-serif', fontSize: 14, letterSpacing: '.04em' }}>🎮 JUGAR{dueno ? ` · ${dueno}` : ''}{grupos.length > 1 ? ` (${grupos.length} cartas)` : ''}</div>
        <button type="button" onClick={deshacer} disabled={!historial.current.length} style={{ ...btn, opacity: historial.current.length ? 1 : 0.4 }}>↶ Deshacer</button>
        <button type="button" onClick={reiniciar} disabled={!total} style={{ ...btn, opacity: total ? 1 : 0.4, borderColor: '#ef4444' }}>🗑 Reiniciar{total ? ` (${total})` : ''}</button>
        {whatsappLink && (
          <a href={whatsappLink} target="_blank" rel="noopener noreferrer" aria-label="Ir al grupo de WhatsApp" title="Ir al grupo de WhatsApp"
                        style={{ width: 34, height: 34, borderRadius: '50%', background: '#25D366', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="#fff" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" /></svg>
                      </a>
        )}
        <div style={{ flexBasis: '100%' }}>
          <FigurasEnJuego figuras={figuras} fila tam={6} plegado={!verFiguras} onToggle={() => setVerFiguras((v) => !v)} />
        </div>
      </div>
      <div style={{ padding: '10px 8px 48px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <p style={{ fontSize: 13, color: '#b5acf0', textAlign: 'center', maxWidth: 440 }}>
          Toca un número del cartón para marcarlo. Tócalo otra vez para quitar la marca. Tus marcas quedan guardadas en este dispositivo.
        </p>
        {grupos.map((g) => {
          const cards = conMarcas.filter((c) => (c.grupo ?? 'n' + c.numero) === g);
          return (
            <div key={g} style={{ width: '100%', maxWidth: 560 }}>
              {cards.length > 1 ? (
                <ComboCard grupo={cards[0].grupo} color={cards[0].color} cartones={cards} onCellClick={tocar} respetarBloqueo compact={false} />
              ) : (
                <MiniCard carton={cards[0]} onCellClick={(n) => tocar(cards[0], n)} respetarBloqueo compact={false} />
              )}
            </div>
          );
        })}
      </div>
    </div>,
    document.body
  );
}

function ConsultaCartonesPanel({ onVolver, mostrarSala = true }) {
  const { cardTheme, cardShape, bloqueoCartonesPendientes } = useSettings();
  const [sorteosPublicos, setSorteosPublicos] = useState(null);
  const [sorteoElegido, setSorteoElegido] = useState(null);
  const [metodo, setMetodo] = useState('numero'); // 'numero' | 'nombre'
  const [numero, setNumero] = useState('');
  const [nombreQuery, setNombreQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState(null);
  const [sorteoNombre, setSorteoNombre] = useState(null);
  const [resultadosNombre, setResultadosNombre] = useState(null);
  const [personaElegida, setPersonaElegida] = useState(null);
  const [copiandoClave, setCopiandoClave] = useState(null);
  const [msgCopia, setMsgCopia] = useState(null);

  async function copiarCarta(clave, cartones, grupo, sorteoColor, opciones = {}) {
    setCopiandoClave(clave);
    setMsgCopia(null);
    try {
      await copiarCartaPNG(cartones, grupo, sorteoColor, opciones);
      setMsgCopia({ clave, texto: '✅ Imagen copiada. Pégala en el grupo de WhatsApp (Ctrl+V).', error: false });
    } catch (e) {
      setMsgCopia({ clave, texto: 'Este navegador no deja copiar la imagen; usa "Descargar".', error: true });
    } finally {
      setCopiandoClave(null);
    }
  }
  const [jugando, setJugando] = useState(false);
  const numeroBuscadoRef = useRef(''); // último valor efectivamente buscado (no el input en vivo, que puede diferir sin haber tocado "Consultar")
  const nombreBuscadoRef = useRef('');
  // Marcas SOLO de esta pantalla (para que el admin compruebe una figura tocando los números cantados).
  // No tienen nada que ver con las marcas de "Jugar mis cartones": no se guardan ni se envían al servidor,
  // y los cartones aquí se muestran sin las marcas del juego. Se borran al hacer otra consulta.
  const [marcasConsulta, setMarcasConsulta] = useState({}); // { idCarton: [numeros] }
  function marcarConsulta(carton, n) {
    // Se marca en todos los cartones que se están viendo y que tengan ese número.
    const visibles = personaElegida ? personaElegida.grupos.flatMap((g) => g.cartones) : (resultado ? resultado.cartones : []);
    const ids = visibles.filter((c) => c.id === carton.id || (c.grid || []).some((fila) => fila.includes(n))).map((c) => c.id);
    setMarcasConsulta((prev) => {
      const estaba = (prev[carton.id] || []).includes(n);
      const sig = { ...prev };
      ids.forEach((id) => {
        const act = sig[id] || [];
        sig[id] = estaba ? act.filter((x) => x !== n) : (act.includes(n) ? act : [...act, n]);
      });
      return sig;
    });
  }
  const conMarcasConsulta = (c) => ({ ...c, marcados: marcasConsulta[c.id] || [] });
  const hayMarcasConsulta = Object.values(marcasConsulta).some((l) => l.length);
  const avisoMarcas = hayMarcasConsulta ? (
    <div className="flex justify-end">
      <button type="button" onClick={() => setMarcasConsulta({})} className="text-xs font-bold text-violet-200 underline">Borrar marcas</button>
    </div>
  ) : null;

  useEffect(() => {
    apiFetch('/sorteos/publicos').then((d) => {
      setSorteosPublicos(d.sorteos);
      if (d.sorteos.length === 1) setSorteoElegido(d.sorteos[0].id);
    });
  }, []);

  // Sin esto, un cartón bloqueado (pago pendiente) quedaba borroso para
  // siempre hasta que la persona volviera a buscar a mano: esta pantalla es
  // pública/sin login y no tenía ningún listener de socket. Re-consulta en
  // silencio (sin tocar `loading`, para no hacer parpadear la UI) apenas el
  // admin confirma el pago de este sorteo — así se desbloquea solo, igual
  // que en la sala de juego.
  useEffect(() => {
    if (!sorteoElegido) return;
    socket.emit('join-sorteo', { sorteoId: sorteoElegido });
    const onCambio = (p) => {
      if (p.sorteoId != sorteoElegido) return;
      if (resultado && numeroBuscadoRef.current) {
        const params = new URLSearchParams({ sorteo_id: sorteoElegido, numero: numeroBuscadoRef.current });
        apiFetch('/cartones/consulta?' + params.toString()).then((d) => { if (d.encontrado) setResultado(d); }).catch(() => {});
      }
      if (personaElegida) {
        const params = new URLSearchParams({ sorteo_id: sorteoElegido, nombre: nombreBuscadoRef.current });
        apiFetch('/cartones/consulta-nombre?' + params.toString()).then((d) => {
          const fresca = d.resultados.find((p) => p.jugador_id === personaElegida.jugador_id);
          if (fresca) setPersonaElegida(fresca);
        }).catch(() => {});
      }
    };
    socket.on('cartones-actualizados', onCambio);
    return () => {
      socket.emit('leave-sorteo', { sorteoId: sorteoElegido });
      socket.off('cartones-actualizados', onCambio);
    };
  }, [sorteoElegido, resultado, personaElegida]);

  function cambiarMetodo(m) {
    setMetodo(m);
    setError('');
    setMsgCopia(null);
    setResultado(null);
    setResultadosNombre(null);
    setPersonaElegida(null);
  }

  async function consultar(e) {
    setMarcasConsulta({});
    e.preventDefault();
    setError('');
    setMsgCopia(null);
    setResultado(null);
    setLoading(true);
    numeroBuscadoRef.current = numero.trim();
    try {
      const params = new URLSearchParams({ sorteo_id: sorteoElegido, numero: numero.trim() });
      const d = await apiFetch('/cartones/consulta?' + params.toString());
      if (!d.encontrado) setError('No encontramos ninguna carta con ese número en este sorteo.');
      else setResultado(d);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function consultarPorNombre(e) {
    setMarcasConsulta({});
    e.preventDefault();
    setError('');
    setMsgCopia(null);
    setResultadosNombre(null);
    setPersonaElegida(null);
    setLoading(true);
    nombreBuscadoRef.current = nombreQuery.trim();
    try {
      const params = new URLSearchParams({ sorteo_id: sorteoElegido, nombre: nombreQuery.trim() });
      const d = await apiFetch('/cartones/consulta-nombre?' + params.toString());
      setSorteoNombre(d.sorteo);
      if (!d.resultados.length) setError('No encontramos cartones a nombre de esa persona en este sorteo.');
      else {
        setResultadosNombre(d.resultados);
        if (d.resultados.length === 1) setPersonaElegida(d.resultados[0]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <h2 className="text-center font-bold text-violet-100 mb-4">Consulta tu Carta</h2>

      {sorteosPublicos && sorteosPublicos.length === 0 && (
        <p className="text-sm text-slate-400 text-center">No hay sorteos activos en este momento.</p>
      )}
      {sorteosPublicos && sorteosPublicos.length > 1 && !sorteoElegido && (
        <div className="space-y-2">
          <p className="text-sm text-slate-400">Elegí el sorteo:</p>
          {sorteosPublicos.map((s) => (
            <button
              key={s.id}
              onClick={() => setSorteoElegido(s.id)}
              className="w-full text-left bg-slate-800/60 hover:bg-slate-800 border-2 border-slate-700 hover:border-bingoaccent rounded-2xl px-4 py-4 text-base font-bold text-slate-100 transition"
            >
              {s.nombre ? `${s.nombre} — ` : ''}{s.color} — {s.fecha_hora?.replace('T', ' ')}
            </button>
          ))}
        </div>
      )}

      {sorteoElegido && (
        <>
          <div className="flex gap-2 mb-3">
            <button
              type="button"
              onClick={() => cambiarMetodo('numero')}
              className={`flex-1 text-base font-black rounded-2xl py-3.5 border-2 transition ${metodo === 'numero' ? 'bg-bingopurple/30 border-bingoaccent text-white' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
            >
              Por número
            </button>
            <button
              type="button"
              onClick={() => cambiarMetodo('nombre')}
              className={`flex-1 text-base font-black rounded-2xl py-3.5 border-2 transition ${metodo === 'nombre' ? 'bg-bingopurple/30 border-bingoaccent text-white' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
            >
              Por nombre
            </button>
          </div>

          {metodo === 'numero' ? (
            <form onSubmit={consultar} className="space-y-3 mb-3">
              <div>
                <label className="block text-white font-black text-lg mb-2">Número de carta o cartón</label>
                <input
                  className="campo-xl"
                  inputMode="numeric" pattern="[0-9]*"
                  value={numero}
                  onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))}
                  placeholder="Ej: 12"
                />
              </div>
              <button disabled={loading || !numero.trim()} className="btn-amarillo w-full rounded-2xl py-4 text-lg uppercase">{loading ? 'Buscando...' : 'Consultar'}</button>
            </form>
          ) : (
            <form onSubmit={consultarPorNombre} className="space-y-3 mb-3">
              <div>
                <label className="block text-white font-black text-lg mb-2">Tu nombre</label>
                <input className="campo-xl" value={nombreQuery} onChange={(e) => setNombreQuery(e.target.value)} placeholder="Ej: María Pérez" />
              </div>
              <button disabled={loading || !nombreQuery.trim()} className="btn-amarillo w-full rounded-2xl py-4 text-lg uppercase">{loading ? 'Buscando...' : 'Consultar'}</button>
            </form>
          )}
        </>
      )}
      {error && <div className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 mb-3">{error}</div>}

      {resultado && (
        <div className="space-y-3">
          <div className="text-sm text-slate-300 text-center flex items-center justify-center gap-2 flex-wrap">
            {resultado.sorteo.nombre ? `${resultado.sorteo.nombre} · ` : ''}Sorteo #{resultado.sorteo.id} · {resultado.sorteo.color} · {resultado.sorteo.fecha_hora?.replace('T', ' ')}
            <Badge tone={resultado.sorteo.estatus === 'en_juego' ? 'yellow' : resultado.sorteo.estatus === 'finalizado' ? 'gray' : 'green'}>{resultado.sorteo.estatus}</Badge>
          </div>
          <div className="flex justify-center"><TemaBadge temaId={cardTheme} /></div>
          <div className="text-center">
            <div className="text-[11px] uppercase tracking-widest text-slate-400 mb-1">Este cartón pertenece a</div>
            <div className="owner-neon-board">
              <span className="owner-neon-text">{resultado.cartones[0].owner_nombre || 'Sin dueño (disponible)'}</span>
            </div>
          </div>
          {avisoMarcas}
          {resultado.cartones.length > 1
            ? <ComboCard grupo={resultado.cartones[0].grupo} color={resultado.cartones[0].color} cartones={resultado.cartones.map(conMarcasConsulta)} onCellClick={(c, n) => marcarConsulta(c, n)} compact={false} respetarBloqueo legible />
            : <MiniCard carton={conMarcasConsulta(resultado.cartones[0])} onCellClick={(n) => marcarConsulta(resultado.cartones[0], n)} compact={false} respetarBloqueo legible />}
          {/* Sin descarga mientras esté bloqueado — el PNG se genera aparte
              del DOM (no hereda el blur), así que mostraría el cartón limpio. */}
          {!(bloqueoCartonesPendientes && resultado.cartones[0]?.estado === 'vendido') && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={() => descargarCartaPNG(resultado.cartones.map(conMarcasConsulta), resultado.cartones[0].grupo, resultado.sorteo.color, { temaId: cardTheme, forma: cardShape, dueno: resultado.cartones[0].owner_nombre })}
                >
                  ⬇ Descargar
                </Button>
                <Button
                  variant="ghost"
                  className="w-full"
                  disabled={copiandoClave === ('resultado')}
                  onClick={() => copiarCarta('resultado', resultado.cartones.map(conMarcasConsulta), resultado.cartones[0].grupo, resultado.sorteo.color, { temaId: cardTheme, forma: cardShape, dueno: resultado.cartones[0].owner_nombre })}
                >
                  {copiandoClave === ('resultado') ? 'Copiando…' : (msgCopia && msgCopia.clave === ('resultado') && !msgCopia.error ? '✅ Copiado' : '📋 Copiar')}
                </Button>
              </div>
              {msgCopia && msgCopia.clave === ('resultado') && (
                <div className={`text-xs text-center ${msgCopia.error ? 'text-amber-300' : 'text-emerald-300'}`}>{msgCopia.texto}</div>
              )}
            </div>
          )}
        </div>
      )}

      {resultadosNombre && resultadosNombre.length > 1 && !personaElegida && (
        <div className="space-y-2">
          <p className="text-sm text-slate-400">Encontramos varias coincidencias — elegí cuál sos:</p>
          {resultadosNombre.map((p) => (
            <button
              key={p.jugador_id}
              onClick={() => setPersonaElegida(p)}
              className="w-full text-left bg-slate-800/60 hover:bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-200 transition"
            >
              {p.nombre} — {p.grupos.length} carta{p.grupos.length === 1 ? '' : 's'}
            </button>
          ))}
        </div>
      )}

      {personaElegida && sorteoNombre && (
        <div className="space-y-3">
          <div className="text-sm text-slate-300 text-center flex items-center justify-center gap-2 flex-wrap">
            {sorteoNombre.nombre ? `${sorteoNombre.nombre} · ` : ''}Sorteo #{sorteoNombre.id} · {sorteoNombre.color} · {sorteoNombre.fecha_hora?.replace('T', ' ')}
            <Badge tone={sorteoNombre.estatus === 'en_juego' ? 'yellow' : sorteoNombre.estatus === 'finalizado' ? 'gray' : 'green'}>{sorteoNombre.estatus}</Badge>
          </div>
          <div className="flex justify-center"><TemaBadge temaId={cardTheme} /></div>
          <div className="text-center">
            <div className="text-[11px] uppercase tracking-widest text-slate-400 mb-1">Este cartón pertenece a</div>
            <div className="owner-neon-board">
              <span className="owner-neon-text">{personaElegida.nombre}</span>
            </div>
          </div>
          {!personaElegida.grupos.length && (
            <p className="text-sm text-slate-500 text-center">Todavía no tiene cartones asignados en este sorteo.</p>
          )}
          {personaElegida.grupos.length > 0 && avisoMarcas}
          {personaElegida.grupos.map((g) => (
            <div key={g.grupo} className="space-y-2">
              {g.cartones.length > 1
                ? <ComboCard grupo={g.grupo} color={g.cartones[0].color} cartones={g.cartones.map(conMarcasConsulta)} onCellClick={(c, n) => marcarConsulta(c, n)} compact={false} respetarBloqueo legible />
                : <MiniCard carton={conMarcasConsulta(g.cartones[0])} onCellClick={(n) => marcarConsulta(g.cartones[0], n)} compact={false} respetarBloqueo legible />}
              {!(bloqueoCartonesPendientes && g.cartones[0]?.estado === 'vendido') && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="ghost"
                      className="w-full"
                      onClick={() => descargarCartaPNG(g.cartones.map(conMarcasConsulta), g.grupo, sorteoNombre.color, { temaId: cardTheme, forma: cardShape, dueno: personaElegida.nombre })}
                    >
                      ⬇ Descargar
                    </Button>
                    <Button
                      variant="ghost"
                      className="w-full"
                      disabled={copiandoClave === ('grupo-' + g.grupo)}
                      onClick={() => copiarCarta('grupo-' + g.grupo, g.cartones.map(conMarcasConsulta), g.grupo, sorteoNombre.color, { temaId: cardTheme, forma: cardShape, dueno: personaElegida.nombre })}
                    >
                      {copiandoClave === ('grupo-' + g.grupo) ? 'Copiando…' : (msgCopia && msgCopia.clave === ('grupo-' + g.grupo) && !msgCopia.error ? '✅ Copiado' : '📋 Copiar')}
                    </Button>
                  </div>
                  {msgCopia && msgCopia.clave === ('grupo-' + g.grupo) && (
                    <div className={`text-xs text-center ${msgCopia.error ? 'text-amber-300' : 'text-emerald-300'}`}>{msgCopia.texto}</div>
                  )}
                </div>
              )}
            </div>
          ))}
          {resultadosNombre && resultadosNombre.length > 1 && (
            <button type="button" onClick={() => setPersonaElegida(null)} className="w-full text-sm text-slate-400 hover:text-slate-200 transition">
              &larr; Elegir otra persona
            </button>
          )}
        </div>
      )}

      {(() => {
        const jugables = personaElegida ? personaElegida.grupos.flatMap((g) => g.cartones) : (resultado ? (resultado.todasDelDueno && resultado.todasDelDueno.length ? resultado.todasDelDueno : resultado.cartones) : []);
        const nCartas = new Set(jugables.map((c) => c.grupo ?? 'n' + c.numero)).size;
        if (!jugables.length || !sorteoElegido) return null;
        return (
          <>
            <button type="button" onClick={() => setJugando(true)} className="btn-amarillo block w-full mt-4 text-center rounded-2xl py-3 text-base uppercase">🎮 Jugar mis cartones{nCartas > 1 ? ` (${nCartas})` : ''}</button>
            {jugando && <JugarCartonesOverlay cartones={jugables} dueno={jugables[0] && jugables[0].owner_nombre} sorteoId={sorteoElegido} figuras={(sorteosPublicos || []).find((x) => x.id == sorteoElegido)?.figuras} onCerrar={() => setJugando(false)} />}
          </>
        );
      })()}
      {onVolver && (
        <button type="button" onClick={onVolver} className="w-full mt-4 text-sm text-slate-400 hover:text-slate-200 transition">
          &larr; Volver
        </button>
      )}
    </>
  );
}

// "Recordarme": guarda nombre+whatsapp en este dispositivo para no tener que
// volver a tipearlos cada vez que se abre la app (ej. después de cerrar
// sesión, o cuando el token de 30 días venció). Es independiente de la
// sesión (el token) -- solo precompleta el formulario, no mantiene logueado
// a nadie por su cuenta.
const RECORDAR_JUGADOR_KEY = 'bingo_jugador_recordado';

// Países disponibles para el WhatsApp: toda Latinoamérica + Estados Unidos + España. `cod` = código telefónico
// (Puerto Rico, República Dominicana y EE. UU. comparten el +1, por eso se elige por `id`).
const PAISES = [
  { id: 'VE', nombre: 'Venezuela', cod: '58', bandera: '🇻🇪' },
  { id: 'CO', nombre: 'Colombia', cod: '57', bandera: '🇨🇴' },
  { id: 'MX', nombre: 'México', cod: '52', bandera: '🇲🇽' },
  { id: 'AR', nombre: 'Argentina', cod: '54', bandera: '🇦🇷' },
  { id: 'BO', nombre: 'Bolivia', cod: '591', bandera: '🇧🇴' },
  { id: 'BR', nombre: 'Brasil', cod: '55', bandera: '🇧🇷' },
  { id: 'CL', nombre: 'Chile', cod: '56', bandera: '🇨🇱' },
  { id: 'CR', nombre: 'Costa Rica', cod: '506', bandera: '🇨🇷' },
  { id: 'CU', nombre: 'Cuba', cod: '53', bandera: '🇨🇺' },
  { id: 'EC', nombre: 'Ecuador', cod: '593', bandera: '🇪🇨' },
  { id: 'SV', nombre: 'El Salvador', cod: '503', bandera: '🇸🇻' },
  { id: 'GT', nombre: 'Guatemala', cod: '502', bandera: '🇬🇹' },
  { id: 'HT', nombre: 'Haití', cod: '509', bandera: '🇭🇹' },
  { id: 'HN', nombre: 'Honduras', cod: '504', bandera: '🇭🇳' },
  { id: 'NI', nombre: 'Nicaragua', cod: '505', bandera: '🇳🇮' },
  { id: 'PA', nombre: 'Panamá', cod: '507', bandera: '🇵🇦' },
  { id: 'PY', nombre: 'Paraguay', cod: '595', bandera: '🇵🇾' },
  { id: 'PE', nombre: 'Perú', cod: '51', bandera: '🇵🇪' },
  { id: 'PR', nombre: 'Puerto Rico', cod: '1', bandera: '🇵🇷' },
  { id: 'DO', nombre: 'República Dominicana', cod: '1', bandera: '🇩🇴' },
  { id: 'UY', nombre: 'Uruguay', cod: '598', bandera: '🇺🇾' },
  { id: 'US', nombre: 'Estados Unidos', cod: '1', bandera: '🇺🇸' },
  { id: 'ES', nombre: 'España', cod: '34', bandera: '🇪🇸' },
];
// Los números de Venezuela se guardan como siempre (04121234567); los de otros países, en formato
// internacional sin "+" (ej. 573001234567). Así los registros viejos siguen funcionando igual.
function formatoWhatsapp(w) {
  const t = String(w || '');
  return t && !t.startsWith('0') ? '+' + t : t;
}

function cargarJugadorRecordado() {
  try {
    const guardado = JSON.parse(localStorage.getItem(RECORDAR_JUGADOR_KEY) || 'null');
    return guardado && guardado.nombre ? { nombre: guardado.nombre, telefono: guardado.telefono || '', pais: guardado.pais || 'VE' } : null;
  } catch (e) { return null; }
}

// Fondo animado de bolas de bingo para la pantalla de bienvenida — decorativo
// puro (pointer-events: none), se mueven solas y se apartan del cursor al
// pasar cerca para que se sienta interactivo sin estorbar los clicks reales.
function BingoBallsBackground() {
  // Fondo de bolas 100% CSS: posiciones y recorridos FIJOS (siempre el mismo
  // patrón, sin reaccionar al mouse) y animadas solo con transform, que el
  // navegador resuelve en la GPU sin ejecutar nada de JavaScript por cuadro.
  // Antes era un <canvas> redibujado 60 veces por segundo con sombras y
  // listeners de mouse, lo más pesado de toda la pantalla de entrada.
  const PALETA = ['#7c4dff', '#a78bfa', '#3b63f0', '#8aa2ff', '#f1eeff', '#5b3df0'];
  const bolas = useMemo(() => {
    const cantidad = Math.max(8, Math.min(16, Math.floor((window.innerWidth * window.innerHeight) / 70000)));
    let semilla = 20240607; // pseudoaleatorio con semilla fija -> mismo patrón siempre
    const rnd = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
    // Texto oscuro o claro según la luminancia del color de la bola
    const textoPara = (hex) => {
      const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 140 ? '#111111' : '#ffffff';
    };
    return Array.from({ length: cantidad }, (_, i) => {
      const color = PALETA[i % PALETA.length];
      const d = 32 + Math.floor(rnd() * 44);
      return {
        key: i, color, texto: textoPara(color), d,
        left: Math.round(rnd() * 96), top: Math.round(rnd() * 96),
        dx: Math.round((rnd() - 0.5) * 120), dy: Math.round((rnd() - 0.5) * 160),
        dur: 16 + Math.floor(rnd() * 14), del: -Math.floor(rnd() * 20),
        num: 1 + Math.floor(rnd() * 75),
      };
    });
  }, []);
  return (
    <div className="bolas-fondo" aria-hidden="true" style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      <style>{`
        .bola-fondo { position: absolute; border-radius: 50%; display: flex; align-items: center; justify-content: center;
          font-weight: 700; opacity: .22; will-change: transform; contain: layout paint style;
          animation: bolaFlota var(--dur) ease-in-out var(--del) infinite alternate; }
        @keyframes bolaFlota { from { transform: translate3d(0,0,0); } to { transform: translate3d(var(--dx), var(--dy), 0); } }
        @media (prefers-reduced-motion: reduce) { .bola-fondo { animation: none; } }
        body.modo-jugar .bolas-fondo { display: none; }
      `}</style>
      {bolas.map((b) => (
        <div
          key={b.key}
          className="bola-fondo"
          style={{
            left: b.left + '%', top: b.top + '%', width: b.d, height: b.d, background: b.color, color: b.texto,
            fontSize: Math.floor(b.d * 0.4), boxShadow: '0 0 14px ' + b.color,
            '--dx': b.dx + 'px', '--dy': b.dy + 'px', '--dur': b.dur + 's', '--del': b.del + 's',
          }}
        >{b.num}</div>
      ))}
    </div>
  );
}

function AuthScreen() {
  const { login } = useAuth();
  const { logoUrl, loginSubtitle } = useSettings();
  // Permite abrir directo en "Consulta tus Cartones" con ?ver=consulta
  // Bingo J&V (como Bingo Coqueta): el jugador no tiene cuenta ni compra en línea. Primero ve la bienvenida con el
  // botón "Consulta tus cartones" y después escribe su número o su nombre. ?ver=consulta abre directo la consulta.
  const [mode, setMode] = useState(() => (new URLSearchParams(window.location.search).get('ver') === 'consulta' ? 'consulta' : 'inicio')); // 'inicio' | 'consulta' | 'admin'
  // Entrada a la sala de juego (enlace directo): nombre o número de UNO de los cartones, sin WhatsApp.
  const [textoSala, setTextoSala] = useState(() => (new URLSearchParams(window.location.search).get('q') || '').slice(0, 80));
  const [opcionesSala, setOpcionesSala] = useState([]);
  const recordado = cargarJugadorRecordado();
  const [nombre, setNombre] = useState(recordado ? recordado.nombre : '');
  const [telefono, setTelefono] = useState(recordado ? recordado.telefono : '');
  const [paisId, setPaisId] = useState(recordado ? recordado.pais : 'VE');
  // Jugador: "Recordarme en este dispositivo" (igual que el admin): deja escritos nombre y WhatsApp la próxima vez y
  // alarga la sesión a 90 días. Si lo desmarca, se borra lo guardado en este dispositivo.
  const [recordarJugador, setRecordarJugador] = useState(true);
  const pais = PAISES.find((x) => x.id === paisId) || PAISES[0];
  // Admin: "Recordarme en este dispositivo" (como en Bingo Z) guarda el usuario (nunca la contraseña) y alarga la
  // sesión a 90 días; la contraseña la ofrece guardar el propio navegador / gestor de contraseñas.
  const ADMIN_RECORDADO_KEY = 'bingo_admin_recordado';
  const adminGuardado = (() => { try { return JSON.parse(localStorage.getItem(ADMIN_RECORDADO_KEY) || 'null'); } catch (e) { return null; } })();
  const [adminForm, setAdminForm] = useState({ username: adminGuardado && adminGuardado.username ? adminGuardado.username : '', password: '' });
  const [recordarAdmin, setRecordarAdmin] = useState(true);
  const [verPassword, setVerPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function entrarJugador(e) {
    e.preventDefault();
    setError('');
    const digitos = telefono.replace(/\D/g, '');
    if (nombre.trim().length < 3) { setError('Escribe tu nombre y apellido'); return; }
    if (pais.id === 'VE' ? digitos.length < 10 : digitos.length < 6) { setError(pais.id === 'VE' ? 'Revisa tu número de WhatsApp: faltan dígitos (ej: 412 1234567)' : 'Revisa tu número de WhatsApp: faltan dígitos'); return; }
    setLoading(true);
    try {
      const data = await apiFetch('/auth/jugador', { method: 'POST', body: JSON.stringify({ nombre: nombre.trim(), whatsapp: digitos, pais: pais.cod, recordar: recordarJugador }) });
      try {
        if (recordarJugador) localStorage.setItem(RECORDAR_JUGADOR_KEY, JSON.stringify({ nombre: data.user.nombre, telefono: digitos, pais: pais.id }));
        else localStorage.removeItem(RECORDAR_JUGADOR_KEY);
      } catch (err) { /* sin almacenamiento: no pasa nada */ }
      login(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function entrarSala(e, textoElegido) {
    if (e) e.preventDefault();
    const texto = (textoElegido || textoSala).trim();
    setError('');
    if (!texto) { setError('Escribe tu nombre o el número de uno de tus cartones'); return; }
    setLoading(true);
    try {
      const data = await apiFetch('/auth/sala', { method: 'POST', body: JSON.stringify({ texto }) });
      if (data.opciones) { setOpcionesSala(data.opciones); return; } // varias personas parecidas: que elija
      login(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function entrarAdmin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      // El teclado del celular puede dejar un espacio al final del usuario: se limpia antes de enviar.
      const usuario = adminForm.username.trim();
      const data = await apiFetch('/auth/login', { method: 'POST', body: JSON.stringify({ username: usuario, password: adminForm.password, recordar: recordarAdmin }) });
      try {
        if (recordarAdmin) {
          localStorage.setItem(ADMIN_RECORDADO_KEY, JSON.stringify({ username: data.user.username }));
          // Chrome/Edge: ofrece guardar la contraseña para no teclearla de nuevo.
          if (window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
            navigator.credentials.store(new window.PasswordCredential({ id: data.user.username, password: adminForm.password, name: data.user.username })).catch(() => {});
          }
        } else {
          localStorage.removeItem(ADMIN_RECORDADO_KEY);
        }
      } catch (err2) { /* sin almacenamiento: no pasa nada */ }
      login(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col relative overflow-hidden">
      <BingoBallsBackground />
      <header className="relative z-10 panel-cabecera">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center gap-3">
          <img src={logoUrl || 'logo.png'} alt="Bingo JY" className="w-14 h-14 rounded-full object-cover bg-white border-2 border-white shadow-lg shrink-0" />
          <div className="leading-tight min-w-0 flex-1">
            <div className="text-white font-black text-xl sm:text-2xl truncate">Bingo JY</div>
            <div className="text-white/90 text-xs sm:text-sm font-bold truncate">{loginSubtitle}</div>
          </div>
          {mode !== 'admin' && (
            <button
              type="button"
              onClick={() => { setMode('admin'); setError(''); }}
              title="Administración"
              aria-label="Administración"
              className="text-white/50 hover:text-white transition text-lg leading-none p-2 shrink-0"
            >🔒</button>
          )}
        </div>
      </header>

      <main className={`relative z-10 flex-1 w-full mx-auto px-4 py-6 sm:py-10 ${mode === 'consulta' ? 'max-w-2xl' : 'max-w-xl'}`}>
        {mode === 'sala' && (
          <>
            <h1 className="text-center text-3xl sm:text-4xl font-black text-white leading-tight mb-2">🎮 Entra a jugar</h1>
            <p className="text-center text-slate-300 text-base sm:text-lg mb-6">Escribe tu nombre o el número de <b>uno</b> de tus cartones. No hace falta que sean todos.</p>
            <form onSubmit={entrarSala} className="panel-naranja rounded-3xl p-5 sm:p-7 space-y-5">
              <div>
                <label htmlFor="rs-sala" className="block text-black font-black text-lg mb-2">Tu nombre o un número de tus cartones</label>
                <input
                  id="rs-sala"
                  className="campo-xl"
                  autoFocus
                  autoComplete="name"
                  value={textoSala}
                  onChange={(e) => { setTextoSala(e.target.value); setOpcionesSala([]); }}
                  placeholder="Ej: María Pérez  o  57"
                />
              </div>
              {opcionesSala.length > 0 && (
                <div className="bg-white rounded-2xl p-3 space-y-2">
                  <div className="text-black font-black text-sm">¿Cuál eres tú?</div>
                  {opcionesSala.map((n) => (
                    <button key={n} type="button" onClick={() => { setTextoSala(n); entrarSala(null, n); }} className="block w-full text-left rounded-xl border-2 border-violet-400 bg-violet-50 hover:bg-violet-100 text-black font-bold px-3 py-2">{n}</button>
                  ))}
                </div>
              )}
              {error && <div className="bg-white text-red-700 font-bold rounded-2xl px-4 py-3 text-base">⚠️ {error}</div>}
              <button disabled={loading} className="btn-amarillo w-full rounded-2xl py-5 text-xl uppercase">
                {loading ? 'Entrando...' : '🎮 Jugar'}
              </button>
            </form>
            <button
              type="button"
              onClick={() => { setMode('inicio'); setError(''); }}
              className="w-full mt-5 rounded-2xl py-4 text-lg font-black border-2 border-bingoaccent text-bingoaccent hover:bg-bingoaccent/10 active:scale-[.98] transition"
            >
              🎟️ Quiero comprar cartones
            </button>
          </>
        )}

        {mode === 'jugador' && (
          <>
            <h1 className="text-center text-3xl sm:text-4xl font-black text-white leading-tight mb-2">¡Compra tus cartones!</h1>
            <p className="text-center text-slate-300 text-base sm:text-lg mb-6">Entra con tu nombre y tu WhatsApp, escoge tus números y listo.</p>
            <form onSubmit={entrarJugador} className="panel-naranja rounded-3xl p-5 sm:p-7 space-y-5">
              <div>
                <label htmlFor="rs-nombre" className="block text-black font-black text-lg mb-2">Nombre completo</label>
                <input
                  id="rs-nombre"
                  className="campo-xl"
                  autoComplete="name"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Nombre y apellido"
                />
              </div>
              <div>
                <label htmlFor="rs-telefono" className="block text-black font-black text-lg mb-2">Número de WhatsApp</label>
                <div className="flex items-stretch">
                  <label className="campo-xl !w-auto !rounded-r-none !border-r-0 relative flex items-center gap-2 shrink-0 bg-slate-100 cursor-pointer" title="Elige tu país">
                    <span aria-hidden="true">{pais.bandera}</span><span>+{pais.cod}</span><span aria-hidden="true" className="text-xs opacity-60">▾</span>
                    <select aria-label="País del número de WhatsApp" value={paisId} onChange={(e) => setPaisId(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-black">
                      {PAISES.map((x) => <option key={x.id} value={x.id}>{x.bandera} {x.nombre} (+{x.cod})</option>)}
                    </select>
                  </label>
                  <input
                    id="rs-telefono"
                    className="campo-xl !rounded-l-none"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value.replace(/[^\d\s-]/g, ''))}
                    placeholder={pais.id === 'VE' ? '412 1234567' : 'Tu número, sin el código del país'}
                  />
                </div>
              </div>
              {error && <div className="bg-white text-red-700 font-bold rounded-2xl px-4 py-3 text-base">⚠️ {error}</div>}
              <label className="flex items-center gap-3 text-base font-bold text-black cursor-pointer select-none">
                <input type="checkbox" className="w-5 h-5 accent-bingoaccent" checked={recordarJugador} onChange={(e) => setRecordarJugador(e.target.checked)} />
                Recordarme en este dispositivo
              </label>
              <button disabled={loading} className="btn-amarillo w-full rounded-2xl py-5 text-xl uppercase">
                {loading ? 'Entrando...' : 'Entrar y comprar cartones'}
              </button>
            </form>
            <button
              type="button"
              onClick={() => { setMode('inicio'); setError(''); }}
              className="w-full mt-5 rounded-2xl py-4 text-lg font-black border-2 border-bingoaccent text-bingoaccent hover:bg-bingoaccent/10 active:scale-[.98] transition"
            >
              🔎 Consulta tus cartones
            </button>
          </>
        )}

        {mode === 'inicio' && (
          <div className="flex flex-col justify-center min-h-[55vh]">
            <h1 className="text-center text-3xl sm:text-4xl font-black text-white leading-tight mb-1">¡Bienvenido a Bingo JY!</h1>
            <div className="text-center text-2xl mb-3 select-none" aria-hidden="true">✨ 🧡 ✨</div>
            <p className="text-center text-slate-300 text-base sm:text-lg mb-6">Busca tus cartones por tu número o por tu nombre y juégalos aquí mismo.</p>
            <div className="rounded-3xl bg-slate-900/85 border-2 border-bingopurple/50 p-5 sm:p-7 space-y-4">
              <button
                type="button"
                onClick={() => setMode('consulta')}
                className="btn-amarillo relative w-full rounded-2xl py-5 px-14 text-xl uppercase text-center"
              >
                <span className="absolute left-5 top-1/2 -translate-y-1/2 text-3xl leading-none" aria-hidden="true">🧾</span>Consulta tus cartones
              </button>
              <p className="text-center text-sm text-slate-400">Escribe el número de tu cartón o tu nombre, mira tus cartones y toca <b>Jugar</b> para marcarlos.</p>
            </div>
          </div>
        )}

        {mode === 'consulta' && (
          <div className="rounded-3xl bg-slate-900/85 border-2 border-bingopurple/50 p-4 sm:p-6">
            <h2 className="flex items-center justify-center gap-2 whitespace-nowrap font-black text-white mb-4 leading-tight" style={{ fontSize: 'clamp(1.05rem, 5.4vw, 1.5rem)' }}><span aria-hidden="true">🔎</span><span>Consulta tus cartones</span></h2>
            <ConsultaCartonesPanel onVolver={() => setMode('inicio')} />
          </div>
        )}

        {mode === 'admin' && (
          <div className="panel-naranja rounded-3xl p-5 sm:p-7">
            <h2 className="text-center text-black font-black text-2xl mb-5">Acceso Administrador</h2>
            <form onSubmit={entrarAdmin} className="space-y-4">
              <div>
                <label className="block text-black font-black text-lg mb-2">Usuario</label>
                <input required name="username" id="admin-usuario" className="campo-xl" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={adminForm.username} onChange={(e) => setAdminForm({ ...adminForm, username: e.target.value })} placeholder="tu_usuario" />
              </div>
              <div>
                <label className="block text-black font-black text-lg mb-2">Contraseña</label>
                <div className="relative">
                  <input required name="password" id="admin-clave" type={verPassword ? 'text' : 'password'} className="campo-xl !pr-14" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={adminForm.password} onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })} placeholder="••••••••" />
                  <button type="button" onClick={() => setVerPassword((v) => !v)} aria-label={verPassword ? 'Ocultar contraseña' : 'Ver contraseña'} title={verPassword ? 'Ocultar contraseña' : 'Ver contraseña'} className="absolute right-3 top-1/2 -translate-y-1/2 text-2xl leading-none p-1 text-slate-500 hover:text-slate-700">{verPassword ? '🙈' : '👁️'}</button>
                </div>
              </div>
              <label className="flex items-center gap-3 text-base font-bold text-black cursor-pointer select-none">
                <input type="checkbox" className="w-5 h-5 accent-bingoaccent" checked={recordarAdmin} onChange={(e) => setRecordarAdmin(e.target.checked)} />
                Recordarme en este dispositivo
              </label>
              {error && <div className="bg-white text-red-700 font-bold rounded-2xl px-4 py-3">⚠️ {error}</div>}
              <button disabled={loading} className="btn-amarillo w-full rounded-2xl py-4 text-lg uppercase">{loading ? 'Procesando...' : 'Ingresar'}</button>
            </form>
            <button
              type="button"
              onClick={() => { setMode('inicio'); setError(''); }}
              className="w-full mt-4 text-sm font-bold text-black/80 hover:text-black transition"
            >
              &larr; Volver
            </button>
          </div>
        )}

        <p className="text-center text-sm mt-8 credito-neon">
          ✨ Desarrollado por: <a href="https://wa.me/qr/G7A2RHXJ42C5J1" target="_blank" rel="noopener noreferrer">Andrews Studio</a> ✨
        </p>
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------------
// LAYOUT
// ---------------------------------------------------------------------------
function Shell({ title, tabs, active, onTab, right, children, neonTitle }) {
  const { logoUrl } = useSettings();
  return (
    <div className="min-h-screen flex">
      <aside className="w-60 shrink-0 bg-slate-950/60 border-r border-bingopurple/20 p-4 hidden md:flex md:flex-col gap-1">
        <div className="flex items-center gap-2 mb-6 px-2">
          <img src={logoUrl || "logo.png"} alt="Bingo JY" className="w-9 h-9 rounded-full object-cover shrink-0" />
          <span className="font-black text-violet-200 text-sm leading-tight">Bingo JY</span>
        </div>
        {tabs.map((t) => (
          <button key={t.key} onClick={() => onTab(t.key)}
            className={`text-left px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition ${active === t.key ? 'bg-gradient-to-r from-bingopurple to-bingoaccent text-white shadow-glow' : 'text-slate-400 hover:bg-slate-800/60'}`}>
            <span>{t.icon}</span>{t.label}
          </button>
        ))}
      </aside>
      <div className="flex-1 flex flex-col min-w-0">
        <header className="border-b border-bingopurple/20 bg-slate-950/40 px-4 md:px-8 py-4 flex items-center justify-between">
          <div>
            {/* El título de la sala del jugador usa el mismo brillo neón
                (credito-neon) que el login, para que se sienta parte del
                mismo diseño en vez de un genérico "Mi Bingo". */}
            <h1 className={neonTitle ? 'text-xl credito-neon' : 'text-lg font-bold text-violet-100'}>{title}</h1>
          </div>
          <div className="flex items-center gap-3">{right}</div>
        </header>
        <div className="flex md:hidden flex-wrap gap-1.5 px-3 py-2 bg-slate-950/50">
          {tabs.map((t) => (
            <button key={t.key} onClick={() => onTab(t.key)} className={`flex-1 min-w-[105px] px-2 py-1.5 rounded-lg text-xs text-center leading-tight ${active === t.key ? 'bg-bingopurple text-white' : 'bg-slate-800 text-slate-400'}`}>{t.icon} {t.label}</button>
          ))}
        </div>
        <main className="flex-1 p-2 md:p-8">{children}</main>
      </div>
    </div>
  );
}

function TopUserMenu() {
  const { user, logout } = useAuth();
  return (
    <div className="flex items-center gap-3">
      {user.role === 'jugador' && user.whatsapp && <Badge tone="green">📱 {formatoWhatsapp(user.whatsapp)}</Badge>}
      <span className="text-sm text-slate-300">{user.role === 'admin' ? user.username : user.nombre}</span>
      <Button variant="ghost" onClick={logout}>Salir</Button>
    </div>
  );
}

// ===========================================================================
// ADMIN · MÓDULO DE SORTEOS
// ===========================================================================
// Editor de figuras personalizadas: cuadrícula 5x5 clickeable (como un
// cartón) para dibujar la figura a mano, con nombre y guardado persistente.
function CustomPatternEditor({ onClose, onCreated }) {
  const [mask, setMask] = useState(() => Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]));
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  function toggle(r, c) {
    if (r === 2 && c === 2) return; // centro = LIBRE, siempre marcado
    setMask((m) => m.map((row, ri) => (ri === r ? row.map((v, ci) => (ci === c ? (v ? 0 : 1) : v)) : row)));
  }

  async function guardar() {
    setError('');
    if (!nombre.trim()) { setError('Ponle un nombre a la figura.'); return; }
    if (!mask.some((row) => row.some((v) => v === 1))) { setError('Marca al menos una casilla.'); return; }
    setGuardando(true);
    try {
      const d = await apiFetch('/patrones-personalizados', { method: 'POST', body: JSON.stringify({ nombre, mascara: mask }) });
      onCreated(d.patron);
      onClose();
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  }

  return (
    <Modal title="Crear figura personalizada" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <Label>Nombre de la figura</Label>
          <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Mi Figura Especial" />
        </div>
        <div>
          <Label>Dibuja la figura sobre el cartón</Label>
          <p className="text-xs text-slate-500 mb-2">Toca las casillas que quieres incluir. El centro (LIBRE) siempre cuenta como marcado.</p>
          <div className="grid grid-cols-5 gap-1.5 max-w-[220px] mx-auto bg-slate-800/40 p-3 rounded-xl border border-bingopurple/20">
            {mask.map((row, r) => row.map((v, c) => {
              const libre = r === 2 && c === 2;
              const activo = v === 1 || libre;
              return (
                <button
                  key={r + '-' + c}
                  type="button"
                  onClick={() => toggle(r, c)}
                  className={`aspect-square rounded flex items-center justify-center text-[9px] font-bold transition ${activo ? 'bg-gradient-to-br from-bingopurple to-bingoaccent text-white' : 'bg-slate-900/80 text-slate-500 hover:bg-slate-700'} ${libre ? 'cursor-default' : 'cursor-pointer active:scale-95'}`}
                >
                  {libre ? 'LIBRE' : ''}
                </button>
              );
            }))}
          </div>
        </div>
        {error && <div className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</div>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={guardando} onClick={guardar}>{guardando ? 'Guardando...' : 'Guardar figura'}</Button>
        </div>
      </div>
    </Modal>
  );
}
// ---------------------------------------------------------------------------
// Asistente para crear un sorteo: UNA pregunta por pantalla (letra y botones grandes) en vez de un formulario largo.
// Pensado para una persona mayor: cada paso explica qué se pide, se puede volver atrás y al final hay un resumen
// para revisar todo antes de crear. Los pasos se arman según los campos que tenga el formulario de este sistema
// (nombre, catálogo o color, combos, premios, regalos, ventas...), así que cada sistema pregunta solo lo suyo.
// ---------------------------------------------------------------------------
// Marco del asistente: ocupa la pantalla (en celular, toda; en computadora, un panel grande) y deja el contenido en tres
// zonas fijas: arriba el avance, en medio la pregunta y abajo los botones. Nada se desplaza: la pregunta se ajusta sola
// (ver CuerpoAjustado).
function MarcoAsistente({ onCerrar, children }) {
  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-0 sm:p-4">
      <div className="relative bg-slate-900 border border-bingopurple/40 sm:rounded-2xl shadow-glow p-4 sm:p-6 w-full sm:max-w-3xl h-[100dvh] sm:h-[min(calc(100dvh-2rem),920px)] flex flex-col pop-in">
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="absolute top-2 right-3 text-slate-400 hover:text-white text-3xl leading-none z-10">&times;</button>
        {children}
      </div>
    </div>
  );
}

// Zona de la pregunta: mide su contenido y lo ajusta al espacio disponible. Si es más alto que el espacio, lo reduce (hasta
// 50%); si sobra espacio, lo AGRANDA (hasta 1.4 veces) para que en computadora no se vea chico. Solo si aun reducido no cabe
// (pantallas muy chicas) permite desplazar.
function CuerpoAjustado({ children }) {
  const caja = React.useRef(null);
  const cont = React.useRef(null);
  const ajustar = () => {
    const c = caja.current, k = cont.current;
    if (!c || !k) return;
    const disponible = c.clientHeight;
    if (!(disponible > 0)) return;
    k.style.transform = 'none'; k.style.width = '100%';
    let alto = k.offsetHeight;
    let esc = 1;
    if (alto > disponible) {
      esc = Math.max(0.5, disponible / alto);
      k.style.transform = `scale(${esc})`;
      k.style.width = `${100 / esc}%`; // usa todo el ancho al reducir
    } else {
      for (const e of [1.4, 1.3, 1.2, 1.1]) { // al agrandar, el contenido se hace más angosto (ancho/e) y por eso más alto: se prueba si cabe
        k.style.width = `${100 / e}%`;
        const h = k.offsetHeight;
        if (h * e <= disponible - 4) { esc = e; alto = h; k.style.transform = `scale(${e})`; break; }
      }
      if (esc === 1) k.style.width = '100%';
    }
    c.style.overflowY = alto * esc > disponible + 2 ? 'auto' : 'hidden';
    c.dataset.escala = esc.toFixed(2);
  };
  React.useLayoutEffect(() => { // se mide al instante y se repite al terminar de acomodarse la pantalla
    ajustar();
    const r = requestAnimationFrame(() => requestAnimationFrame(ajustar));
    const t = setTimeout(ajustar, 250);
    return () => { cancelAnimationFrame(r); clearTimeout(t); };
  });
  React.useEffect(() => {
    window.addEventListener('resize', ajustar);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(ajustar) : null;
    if (ro) ro.observe(caja.current); // solo la caja (la ventana); observar el contenido haría un bucle porque aquí cambiamos su ancho
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(ajustar);
    return () => { window.removeEventListener('resize', ajustar); if (ro) ro.disconnect(); };
  }, []);
  return (
    <div ref={caja} data-cuerpo-ajustado="1" className="flex-1 min-h-0 overflow-hidden">
      <div ref={cont} style={{ transformOrigin: 'top left' }}>{children}</div>
    </div>
  );
}

function AsistenteSorteo({ form, setForm, catalogos, patrones, toggleFigura, setFiguraPorcentaje, setFiguraMonto, cambiarModoPremio, moverFigura, onCrearFigura, onCancelar, onCrear, error, creando }) {
  const [paso, setPaso] = useState(0);
  const [aviso, setAviso] = useState('');
  const [fecha, setFecha] = useState(form.fecha_hora ? form.fecha_hora.slice(0, 10) : '');
  const [hora, setHora] = useState(form.fecha_hora ? form.fecha_hora.slice(11, 16) : '');

  const listaCatalogos = catalogos || [];
  const normales = listaCatalogos.filter((c) => !c.es_regalo && !c.es_pronto_pago);
  const deRegalo = listaCatalogos.filter((c) => c.es_regalo);
  const catalogo = listaCatalogos.find((c) => String(c.id) === String(form.catalogo_imagenes_id));
  const catRegalo = listaCatalogos.find((c) => String(c.id) === String(form.regalo_catalogo_id));
  const coloresSistema = typeof COLORS !== 'undefined' ? COLORS : [];
  const combosSistema = typeof COMBOS !== 'undefined' ? COMBOS : [];

  // Qué campos tiene el formulario de ESTE sistema
  const tieneNombre = 'nombre' in form;
  const tieneCatalogo = 'catalogo_imagenes_id' in form;
  const tieneColor = !tieneCatalogo && coloresSistema.length > 1;
  const tieneCombos = !tieneCatalogo && 'tipo_venta' in form && combosSistema.length > 1;
  const tieneOculto = 'oculto' in form;
  const tienePagoPropio = 'minutos_pago' in form;
  const tieneMatador = form.figuras.some((f) => f.patron === 'carton_lleno_picado' && 'numero_compatible' in f);
  const numeroMatador = (form.figuras.find((f) => f.patron === 'carton_lleno_picado') || {}).numero_compatible;
  const tieneGanancia = 'porcentaje_ganancia' in form; // algunos sistemas ya no manejan % de ganancia
  const tieneModo = typeof cambiarModoPremio === 'function'; // ni elegir el modo de premio (solo monto fijo)
  const regaloTipo = 'regalo_catalogo_id' in form ? 'catalogo' : 'regalo_desde' in form ? 'rango' : 'cantidad_regalos' in form ? 'cantidad' : null;

  useEffect(() => { // sistemas con un solo color: se fija solo
    if (!tieneCatalogo && coloresSistema.length === 1 && form.color !== coloresSistema[0]) setForm((x) => ({ ...x, color: coloresSistema[0] }));
  }, []);

  const pasos = [
    ...(tieneNombre ? ['nombre'] : []),
    ...('fecha_hora' in form ? ['fecha'] : []), // sin día/hora: el sorteo toma la fecha de cuando se crea
    ...(tieneCatalogo ? ['catalogo'] : []),
    ...(tieneColor ? ['color'] : []),
    ...(tieneCombos ? ['combos'] : []),
    'cantidad', 'costo', ...(tieneGanancia ? ['ganancia'] : []), ...(tieneModo ? ['modo'] : []), 'figuras', ...(tieneMatador ? ['matador'] : []),
    ...(form.modo_premio !== 'sin_premio' && form.figuras.length ? ['premios_fig'] : []),
    ...(moverFigura && form.figuras.length > 1 ? ['orden'] : []),
    ...(regaloTipo === 'catalogo' ? ['regalo', ...(form.regalo_activo ? ['regalo_catalogo', 'regalo_cada'] : [])] : []),
    ...(regaloTipo === 'rango' ? ['regalo', ...(form.regalo_activo ? ['regalo_rango', 'regalo_cada'] : [])] : []),
    ...(regaloTipo === 'cantidad' ? ['regalo_cantidad'] : []),
    ...(tieneOculto ? ['oculto'] : []),
    ...(tienePagoPropio ? ['tiempo_pago'] : []),
    'resumen',
  ];
  const indice = Math.min(paso, pasos.length - 1);
  const clave = pasos[indice];

  // Tiempo para pagar: el formulario guarda los minutos; aquí se edita como «número + unidad».
  const [pagoUnidadForm, setPagoUnidadForm] = useState(() => { const m = Number(form.minutos_pago) || 0; return m && m % 1440 === 0 ? '1440' : m && m % 60 === 0 ? '60' : m ? '1' : '1440'; });
  const [pagoValorForm, setPagoValorForm] = useState(() => { const m = Number(form.minutos_pago) || 0; if (!m) return ''; return String(m / (m % 1440 === 0 ? 1440 : m % 60 === 0 ? 60 : 1)); });
  function guardarPagoForm(valor, unidad) {
    setPagoValorForm(valor); setPagoUnidadForm(unidad);
    const n = valor === '' ? '' : Math.round(Number(valor) * Number(unidad));
    setForm((x) => ({ ...x, minutos_pago: Number.isFinite(n) && n > 0 ? n : '' }));
  }
  const hoy = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10); // hora de Venezuela
  const manana = new Date(Date.now() - 4 * 3600 * 1000 + 24 * 3600 * 1000).toISOString().slice(0, 10);
  function guardarFechaHora(f, h) {
    setFecha(f); setHora(h);
    setForm((x) => ({ ...x, fecha_hora: f && h ? `${f}T${h}` : '' }));
  }
  const cantidad = parseInt(form.rango_hasta, 10) || 0;
  const desdeNum = parseInt(form.rango_desde, 10) || 1;
  const maxCartones = catalogo ? catalogo.total_imagenes : null;
  const combo = tieneCombos && Number(form.tipo_venta) > 1;
  // Con combos cada venta lleva varios cartones: el último número de cartón es cantidad x cartones por combo.
  const ultimoNumero = combo ? cantidad * Number(form.tipo_venta) : cantidad;
  const unidad = combo ? 'combos' : 'cartones';
  const sumaPorcentaje = +form.figuras.reduce((s, f) => s + (Number(f.porcentaje) || 0), 0).toFixed(2);
  const etiquetaFigura = (k) => (patrones.find((p) => p.key === k) || {}).label || k;

  function etiquetaHora(h) {
    const [hh, mm] = h.split(':').map(Number);
    return `${hh % 12 === 0 ? 12 : hh % 12}:${String(mm).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`;
  }
  function textoFecha() {
    if (!form.fecha_hora) return '';
    const [d, t] = form.fecha_hora.split('T');
    const [y, m, dd] = d.split('-').map(Number);
    const [hh, mm] = (t || '00:00').split(':').map(Number);
    const dia = new Date(y, m - 1, dd).toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return `${dia}, ${etiquetaHora(`${hh}:${mm}`)}`;
  }
  // Estado del rango de regalo (modo "rango": cartas desde-hasta, aparte de las de venta o reservadas dentro de ellas)
  function estadoRegaloRango() {
    const d = Number(form.regalo_desde), h = Number(form.regalo_hasta);
    if (!(d > 0 && h >= d)) return null;
    // Se compara por CARTAS (también con combos: la carta de regalo es un combo igual a los de venta).
    const rd = desdeNum, rh = cantidad;
    if (h < rd || d > rh) return { ok: true, texto: `Se crearán ${h - d + 1} cartas de regalo nuevas (de la ${d} a la ${h}), aparte de las que se venden.` };
    if (d >= rd && h <= rh) return { ok: true, texto: `Se reservarán ${h - d + 1} cartas de las que se venden (de la ${d} a la ${h}): dejarán de estar a la venta.` };
    return { ok: false, texto: `El regalo no puede quedar a medias entre las cartas de venta (de la ${rd} a la ${rh}). Elija todo después de la ${rh} o todo dentro.` };
  }

  // Devuelve el mensaje de error del paso actual (o '' si todo está bien para seguir).
  function revisar() {
    if (clave === 'fecha') {
      if (!fecha) return 'Falta elegir el día del sorteo.';
      if (!hora) return 'Falta elegir la hora del sorteo.';
    }
    if (clave === 'catalogo' && !form.catalogo_imagenes_id) return 'Toque uno de los cartones de la lista para elegirlo.';
    if (clave === 'cantidad') {
      if (!(cantidad >= desdeNum)) return `Escriba cuántos ${unidad} va a vender (al menos 1).`;
      if (maxCartones != null && cantidad > maxCartones) return `Ese grupo solo tiene ${maxCartones} cartones. Escriba ${maxCartones} o menos.`;
    }
    if (clave === 'costo' && (form.costo === '' || Number(form.costo) < 0 || Number.isNaN(Number(form.costo)))) return 'Escriba cuánto cuesta (puede ser 0).';
    if (clave === 'ganancia' && (form.porcentaje_ganancia === '' || Number(form.porcentaje_ganancia) < 0 || Number(form.porcentaje_ganancia) > 100)) return 'Escriba un porcentaje entre 0 y 100.';
    if (clave === 'figuras' && !form.figuras.length) return 'Toque al menos una figura para jugar.';
    if (clave === 'matador' && !(Number.isInteger(Number(numeroMatador)) && Number(numeroMatador) >= 1 && Number(numeroMatador) <= 75 && numeroMatador !== '')) return 'Escriba un número del 1 al 75 para el Matador.';
    if (clave === 'premios_fig') {
      if (form.modo_premio === 'porcentaje' && sumaPorcentaje !== 100) return `Los porcentajes deben sumar 100 (ahora suman ${sumaPorcentaje}).`;
      if (form.modo_premio === 'monto_fijo' && form.figuras.some((f) => !(Number(f.monto) > 0))) return 'Cada figura necesita un monto mayor a 0.';
    }
    if (clave === 'regalo_catalogo' && !form.regalo_catalogo_id) return 'Toque el catálogo de cartones de regalo.';
    if (clave === 'regalo_rango') {
      const e = estadoRegaloRango();
      if (!e) return 'Escriba desde qué carta y hasta qué carta van los regalos.';
      if (!e.ok) return e.texto;
    }
    if (clave === 'regalo_cada' && !(parseInt(regaloTipo === 'rango' ? form.regalo_cada : form.regalo_compra_cantidad, 10) >= 1)) return 'Escriba cada cuántas pagadas se regala una (por ejemplo 3).';
    if (clave === 'regalo_cantidad' && (form.cantidad_regalos === '' || !(Number(form.cantidad_regalos) >= 0))) return 'Escriba cuántos regalos (0 si no hay).';
    return '';
  }
  function siguiente() {
    const e = revisar();
    if (e) { setAviso(e); return; }
    setAviso('');
    setPaso(indice + 1);
  }
  function atras() { setAviso(''); setPaso(Math.max(0, indice - 1)); }
  function irA(k) { const i = pasos.indexOf(k); if (i >= 0) { setAviso(''); setPaso(i); } }
  function responderSiNo(campo, valor) { setForm((x) => ({ ...x, [campo]: valor })); setAviso(''); setPaso(indice + 1); }
  function alEnter(e) { if (e.key === 'Enter') { e.preventDefault(); siguiente(); } }
  function ponerNumeroMatador(v) { setForm((x) => ({ ...x, figuras: x.figuras.map((f) => (f.patron === 'carton_lleno_picado' ? { ...f, numero_compatible: v === '' ? '' : Number(v) } : f)) })); }
  function ponerNumero(campo, valor) { setForm((x) => ({ ...x, [campo]: valor })); }

  const titulo = 'text-xl sm:text-3xl font-black text-slate-100 leading-tight text-center';
  const ayuda = 'text-sm sm:text-lg text-slate-400 text-center mt-1';
  const campoGrande = 'w-full bg-slate-800/70 border-2 border-slate-600 focus:border-bingoaccent focus:outline-none rounded-xl px-4 py-4 text-2xl font-bold text-center text-slate-100';
  const botonGrande = 'w-full py-4 text-xl rounded-2xl';
  const tarjetaOpcion = (activa) => `w-full text-left rounded-2xl border-2 px-4 py-4 transition active:scale-[0.98] ${activa ? 'border-bingoaccent bg-bingopurple/20' : 'border-slate-700 bg-slate-800/40 hover:border-slate-500'}`;
  const badgeFig = (k) => (typeof badgeDePatron === 'function' ? badgeDePatron(k) : undefined);

  function ListaCatalogos({ lista, valor, onElegir, vacio }) {
    if (!lista.length) return <p className="text-lg text-amber-400 text-center">{vacio}</p>;
    return (
      <div className="space-y-3">
        {lista.map((c) => {
          const activa = String(valor) === String(c.id);
          return (
            <button type="button" key={c.id} onClick={() => { onElegir(c); setAviso(''); }} className={tarjetaOpcion(activa)}>
              <div className="flex items-center gap-3">
                <span className={`text-3xl ${activa ? '' : 'opacity-30'}`}>{activa ? '✅' : '⬜'}</span>
                <div>
                  <div className="text-xl font-extrabold text-slate-100">{c.nombre}</div>
                  <div className="text-base text-slate-400">{c.total_imagenes} cartones · color {c.color}</div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  }
  function Opciones({ lista, valor, onElegir, columnas = 1 }) {
    const compacto = columnas > 1;
    return (
      <div className={compacto ? 'grid grid-cols-3 gap-2' : 'space-y-3'}>
        {lista.map((o) => {
          const activa = String(valor) === String(o.valor);
          if (compacto) {
            return (
              <button type="button" key={o.valor} onClick={() => { onElegir(o.valor); setAviso(''); }} className={`rounded-xl border-2 px-2 py-2 text-center text-base font-extrabold text-slate-100 transition active:scale-[0.97] ${activa ? 'border-bingoaccent bg-bingopurple/20' : 'border-slate-700 bg-slate-800/40 hover:border-slate-500'}`}>
                <span className={activa ? '' : 'opacity-30'}>{activa ? '✅' : '⬜'}</span> {o.titulo}
              </button>
            );
          }
          return (
            <button type="button" key={o.valor} onClick={() => { onElegir(o.valor); setAviso(''); }} className={tarjetaOpcion(activa)}>
              <div className="flex items-center gap-3">
                <span className={`text-3xl ${activa ? '' : 'opacity-30'}`}>{activa ? '✅' : '⬜'}</span>
                <div>
                  <div className="text-xl font-extrabold text-slate-100">{o.titulo}</div>
                  {o.detalle && <div className="text-base text-slate-400">{o.detalle}</div>}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  }
  function SiNo({ campo, pregunta, ayudaTexto, emoji }) {
    return (
      <div className="space-y-3">
        <h3 className={titulo}>{pregunta}</h3>
        {ayudaTexto && <p className={ayuda}>{ayudaTexto}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Button className={botonGrande} onClick={() => responderSiNo(campo, true)}>{emoji || '✅'} Sí</Button>
          <Button variant="ghost" className={botonGrande} onClick={() => responderSiNo(campo, false)}>No</Button>
        </div>
        <p className="text-center text-base text-slate-500">Ahora está en: <b className="text-slate-300">{form[campo] ? 'Sí' : 'No'}</b></p>
      </div>
    );
  }
  const fila = (etiqueta, valor, paraCambiar, ancho) => (
    <div className={`flex flex-col bg-slate-800/40 rounded-xl px-3 py-2 ${ancho ? 'col-span-2' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs uppercase tracking-wide text-slate-400">{etiqueta}</div>
        {paraCambiar && <button type="button" onClick={() => irA(paraCambiar)} className="shrink-0 text-sm font-bold text-bingoaccent underline">Cambiar</button>}
      </div>
      <div className="text-base font-bold text-slate-100 leading-snug">{valor}</div>
    </div>
  );

  const etiquetasFiguras = form.figuras.map((f) => etiquetaFigura(f.patron));
  const textoModo = { porcentaje: 'Porcentaje del acumulado', monto_fijo: 'Monto fijo en Bs', sin_premio: 'Sin montos por ahora' }[form.modo_premio] || form.modo_premio;
  const textoPremiosFig = form.modo_premio === 'porcentaje' ? form.figuras.map((f) => `${etiquetaFigura(f.patron)} ${f.porcentaje}%`).join(', ')
    : form.modo_premio === 'monto_fijo' ? form.figuras.map((f) => `${etiquetaFigura(f.patron)} Bs ${f.monto}`).join(', ') : '';
  const ultimo = clave === 'resumen';
  const sinOpciones = (clave === 'catalogo' && !normales.length) || (clave === 'regalo_catalogo' && !deRegalo.length);
  const esSiNo = ['regalo', 'oculto'].includes(clave);
  const conEnter = ['nombre', 'fecha', 'matador', 'cantidad', 'costo', 'ganancia', 'regalo_rango', 'regalo_cada', 'regalo_cantidad', 'tiempo_pago'].includes(clave);

  return (
    <div className="flex flex-col h-full min-h-0 gap-3" onKeyDown={conEnter ? alEnter : undefined}>
      <div className="shrink-0 pr-8">
        <div className="flex items-center justify-between text-base sm:text-xl font-bold text-slate-300 mb-1">
          <span>Paso {indice + 1} de {pasos.length}</span>
          <span className="text-slate-500">Nuevo sorteo</span>
        </div>
        <div className="h-3 sm:h-4 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-gradient-to-r from-bingopurple to-bingoaccent transition-all" style={{ width: `${((indice + 1) / pasos.length) * 100}%` }} /></div>
      </div>

      <CuerpoAjustado>
      {clave === 'nombre' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Quiere ponerle un nombre al sorteo?</h3>
          <p className={ayuda}>Es opcional. Sirve para reconocerlo si tiene más de uno. Por ejemplo: "Sorteo de las 3pm". Si no quiere, toque "Siguiente".</p>
          <input type="text" className={campoGrande} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej: Sorteo de las 3pm" autoFocus />
        </div>
      )}

      {clave === 'fecha' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Qué día y a qué hora es el sorteo?</h3>
          <p className={ayuda}>Toque el día y luego la hora.</p>
          <div>
            <div className="text-lg font-bold text-slate-300 mb-1 text-center">📅 Día</div>
            <input type="date" className={campoGrande} value={fecha} onChange={(e) => guardarFechaHora(e.target.value, hora)} />
            <div className="grid grid-cols-2 gap-3 mt-3">
              <Button variant="ghost" className="py-3 text-lg" onClick={() => guardarFechaHora(hoy, hora)}>Hoy</Button>
              <Button variant="ghost" className="py-3 text-lg" onClick={() => guardarFechaHora(manana, hora)}>Mañana</Button>
            </div>
          </div>
          <div>
            <div className="text-lg font-bold text-slate-300 mb-1 text-center">⏰ Hora</div>
            <input type="time" className={campoGrande} value={hora} onChange={(e) => guardarFechaHora(fecha, e.target.value)} />
            <div className="grid grid-cols-4 gap-2 mt-3">
              {['12:00', '15:00', '17:00', '20:00'].map((h) => (
                <Button key={h} variant="ghost" className={`py-3 text-base ${hora === h ? '!border-bingoaccent !bg-bingopurple/30' : ''}`} onClick={() => guardarFechaHora(fecha, h)}>{etiquetaHora(h)}</Button>
              ))}
            </div>
          </div>
        </div>
      )}

      {clave === 'catalogo' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Con qué cartones van a jugar?</h3>
          <p className={ayuda}>Toque el grupo de cartones que quiere usar.</p>
          <ListaCatalogos
            lista={normales}
            valor={form.catalogo_imagenes_id}
            onElegir={(c) => setForm((x) => ({ ...x, catalogo_imagenes_id: String(c.id), color: c.color }))}
            vacio='Todavía no hay cartones cargados. Cancele y entre primero a "🖼️ Cartones Personalizados" para crear el grupo de cartones.'
          />
        </div>
      )}

      {clave === 'color' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿De qué color son los cartones?</h3>
          <p className={ayuda}>Toque el color.</p>
          <Opciones columnas={3} lista={coloresSistema.map((c) => ({ valor: c, titulo: c }))} valor={form.color} onElegir={(v) => setForm((x) => ({ ...x, color: v }))} />
        </div>
      )}

      {clave === 'combos' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Cómo se vende: un cartón o en combo?</h3>
          <p className={ayuda}>Un combo son varios cartones juntos por un solo precio.</p>
          <Opciones lista={combosSistema.map((c) => ({ valor: c, titulo: c === 1 ? '1 cartón' : `Combo de ${c} cartones` }))} valor={form.tipo_venta} onElegir={(v) => setForm((x) => ({ ...x, tipo_venta: Number(v) }))} />
        </div>
      )}

      {clave === 'cantidad' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Cuántos {unidad} va a vender?</h3>
          <p className={ayuda}>
            {maxCartones != null ? `Ese grupo tiene ${maxCartones} cartones. ` : ''}Se numeran desde el {desdeNum} hasta el número que escriba.
          </p>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setForm((x) => ({ ...x, rango_hasta: Math.max(1, (parseInt(x.rango_hasta, 10) || 0) - 1) }))} className="w-16 h-16 shrink-0 rounded-2xl bg-slate-800 border-2 border-slate-600 text-4xl font-black text-slate-100 active:scale-95">−</button>
            <input type="number" inputMode="numeric" min="1" max={maxCartones || undefined} className={campoGrande} value={form.rango_hasta} onChange={(e) => ponerNumero('rango_hasta', e.target.value)} autoFocus />
            <button type="button" onClick={() => setForm((x) => ({ ...x, rango_hasta: (parseInt(x.rango_hasta, 10) || 0) + 1 }))} className="w-16 h-16 shrink-0 rounded-2xl bg-slate-800 border-2 border-slate-600 text-4xl font-black text-slate-100 active:scale-95">+</button>
          </div>
          {maxCartones != null && (
            <Button variant="ghost" className="py-3 text-lg w-full" onClick={() => ponerNumero('rango_hasta', maxCartones)}>Usar todos ({maxCartones})</Button>
          )}
        </div>
      )}

      {clave === 'costo' && (
        <div className="space-y-3">
          <h3 className={titulo}>{combo ? '¿Cuánto cuesta cada combo?' : '¿Cuánto cuesta cada cartón?'}</h3>
          <p className={ayuda}>Escriba el precio en bolívares (Bs).</p>
          <div className="flex items-center gap-3">
            <span className="text-3xl font-black text-slate-300">Bs</span>
            <input type="number" inputMode="decimal" step="0.01" min="0" className={campoGrande} value={form.costo} onChange={(e) => setForm({ ...form, costo: e.target.value === '' ? '' : Number(e.target.value) })} autoFocus />
          </div>
        </div>
      )}

      {clave === 'ganancia' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Qué porcentaje es su ganancia?</h3>
          <p className={ayuda}>Es lo que usted se queda de lo vendido. El resto se reparte en premios.</p>
          <div className="flex items-center gap-3">
            <input type="number" inputMode="decimal" min="0" max="100" className={campoGrande} value={form.porcentaje_ganancia} onChange={(e) => setForm({ ...form, porcentaje_ganancia: e.target.value === '' ? '' : Number(e.target.value) })} autoFocus />
            <span className="text-3xl font-black text-slate-300">%</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[10, 20, 30, 40].map((p) => (
              <Button key={p} variant="ghost" className={`py-3 text-lg ${Number(form.porcentaje_ganancia) === p ? '!border-bingoaccent !bg-bingopurple/30' : ''}`} onClick={() => setForm({ ...form, porcentaje_ganancia: p })}>{p}%</Button>
            ))}
          </div>
        </div>
      )}

      {clave === 'modo' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Cómo se definen los premios?</h3>
          <p className={ayuda}>Toque una opción.</p>
          <Opciones
            lista={[
              { valor: 'porcentaje', titulo: 'Porcentaje del acumulado', detalle: 'Cada figura se lleva un % de lo recaudado' },
              { valor: 'monto_fijo', titulo: 'Monto fijo en Bs', detalle: 'Cada figura tiene un monto fijo' },
              { valor: 'sin_premio', titulo: 'Sin montos por ahora', detalle: 'Solo elige las figuras; el monto se define después' },
            ]}
            valor={form.modo_premio}
            onElegir={(v) => cambiarModoPremio(v)}
          />
        </div>
      )}

      {clave === 'figuras' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Qué figuras se van a jugar?</h3>
          <p className={ayuda}>Toque cada figura que quiere jugar. Puede elegir varias.</p>
          <div className="grid grid-cols-3 gap-2">
            {patrones.map((p) => {
              const activa = form.figuras.some((f) => f.patron === p.key);
              return (
                <button type="button" key={p.key} onClick={() => { toggleFigura(p.key); setAviso(''); }} className={`w-full rounded-xl border-2 px-1 py-2 text-center transition active:scale-[0.97] ${activa ? 'border-bingoaccent bg-bingopurple/20' : 'border-slate-700 bg-slate-800/40 hover:border-slate-500'}`}>
                  <div className="flex items-center justify-center gap-1">
                    <span className={`text-xl ${activa ? '' : 'opacity-30'}`}>{activa ? '✅' : '⬜'}</span>
                    <PatternGrid mask={p.preview} size={12} badge={badgeFig(p.key)} />
                  </div>
                  <div className="text-sm font-extrabold text-slate-100 leading-tight mt-1">{p.label}</div>
                </button>
              );
            })}
          </div>
          <button type="button" onClick={onCrearFigura} className="w-full text-center text-lg font-bold text-bingoaccent underline py-1">+ Crear otra figura (dibujarla)</button>
          {form.figuras.length > 0 && <p className="text-lg font-bold text-emerald-400 text-center">Elegidas: {etiquetasFiguras.join(', ')}</p>}
        </div>
      )}

      {clave === 'matador' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Cuál es el número del Matador?</h3>
          <p className={ayuda}>Escriba un número del 1 al 75. Si ese número sale antes de que alguien complete el Cartón Lleno, el Matador se cierra solo. Después, el Matador se gana justo con ese número.</p>
          <input type="number" inputMode="numeric" min="1" max="75" className={campoGrande} value={numeroMatador} onChange={(e) => ponerNumeroMatador(e.target.value)} placeholder="Ej: 7" autoFocus />
        </div>
      )}

      {clave === 'premios_fig' && (
        <div className="space-y-3">
          <h3 className={titulo}>{form.modo_premio === 'porcentaje' ? '¿Qué porcentaje gana cada figura?' : '¿Cuántos bolívares gana cada figura?'}</h3>
          <p className={ayuda}>{form.modo_premio === 'porcentaje' ? 'Los porcentajes de todas las figuras deben sumar 100.' : 'Escriba el monto de cada figura.'}</p>
          <div className="space-y-3">
            {form.figuras.map((f) => (
              <div key={f.patron} className="flex items-center gap-3 bg-slate-800/40 rounded-2xl px-3 py-3">
                <span className="flex-1 text-xl font-extrabold text-slate-100">{etiquetaFigura(f.patron)}</span>
                {form.modo_premio === 'monto_fijo' && <span className="text-2xl font-black text-slate-300">Bs</span>}
                <input
                  type="number" inputMode="decimal" min="0" step="0.01"
                  className="w-32 bg-slate-800/70 border-2 border-slate-600 focus:border-bingoaccent focus:outline-none rounded-xl px-3 py-3 text-2xl font-bold text-center text-slate-100"
                  value={form.modo_premio === 'porcentaje' ? f.porcentaje : f.monto}
                  onChange={(e) => (form.modo_premio === 'porcentaje' ? (setFiguraPorcentaje || (() => {}))(f.patron, Number(e.target.value)) : (setFiguraMonto || (() => {}))(f.patron, Number(e.target.value)))}
                />
                {form.modo_premio === 'porcentaje' && <span className="text-2xl font-black text-slate-300">%</span>}
              </div>
            ))}
          </div>
          {form.modo_premio === 'porcentaje' && (
            <p className={`text-xl font-black text-center ${sumaPorcentaje === 100 ? 'text-emerald-400' : 'text-red-400'}`}>Suman {sumaPorcentaje}%{sumaPorcentaje !== 100 ? ' (deben sumar 100)' : ' ✔'}</p>
          )}
        </div>
      )}

      {clave === 'orden' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿En qué orden se juegan las figuras?</h3>
          <p className={ayuda}>Se juega una figura a la vez, de arriba hacia abajo. Use las flechas para cambiar el orden.</p>
          <div className="space-y-3">
            {form.figuras.map((f, i) => (
              <div key={f.patron} className="flex items-center gap-3 bg-slate-800/40 rounded-2xl px-3 py-3">
                <span className="w-10 h-10 rounded-full bg-bingopurple/40 text-xl font-black text-slate-100 flex items-center justify-center shrink-0">{i + 1}</span>
                <span className="flex-1 text-xl font-extrabold text-slate-100">{etiquetaFigura(f.patron)}</span>
                <button type="button" disabled={i === 0} onClick={() => moverFigura(f.patron, -1)} className="w-12 h-12 rounded-xl bg-slate-700 text-2xl text-slate-100 disabled:opacity-30 active:scale-95">⬆</button>
                <button type="button" disabled={i === form.figuras.length - 1} onClick={() => moverFigura(f.patron, 1)} className="w-12 h-12 rounded-xl bg-slate-700 text-2xl text-slate-100 disabled:opacity-30 active:scale-95">⬇</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {clave === 'regalo' && (
        <SiNo
          campo="regalo_activo"
          emoji="🎁"
          pregunta="¿Va a regalar cartones?"
          ayudaTexto={regaloTipo === 'rango' ? 'Se regala una carta cada cierta cantidad de cartas pagadas por una misma persona.' : 'Por ejemplo, regalar un cartón extra cada cierta cantidad de cartones pagados.'}
        />
      )}

      {clave === 'regalo_catalogo' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Qué cartones va a regalar?</h3>
          <p className={ayuda}>Toque el grupo de cartones de regalo.</p>
          <ListaCatalogos
            lista={deRegalo}
            valor={form.regalo_catalogo_id}
            onElegir={(c) => setForm((x) => ({ ...x, regalo_catalogo_id: String(c.id) }))}
            vacio='No hay cartones de regalo cargados. Toque "Atrás" y conteste "No", o cree primero ese grupo en "🖼️ Cartones Personalizados".'
          />
        </div>
      )}

      {clave === 'regalo_rango' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Cuáles cartas se regalan?</h3>
          <p className={ayuda}>Las cartas de venta son de la {desdeNum} a la {cantidad}. Lo normal es regalar las que siguen: por ejemplo de la {cantidad + 1} a la {cantidad + 10}.</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-lg font-bold text-slate-300 mb-1 text-center">Desde la carta</div>
              <input type="number" inputMode="numeric" min="1" className={campoGrande} value={form.regalo_desde} onChange={(e) => setForm({ ...form, regalo_desde: e.target.value })} placeholder={`Ej: ${cantidad + 1}`} autoFocus />
            </div>
            <div>
              <div className="text-lg font-bold text-slate-300 mb-1 text-center">Hasta la carta</div>
              <input type="number" inputMode="numeric" min="1" className={campoGrande} value={form.regalo_hasta} onChange={(e) => setForm({ ...form, regalo_hasta: e.target.value })} placeholder={`Ej: ${cantidad + 10}`} />
            </div>
          </div>
          {estadoRegaloRango() && (
            <p className={`text-lg font-bold text-center ${estadoRegaloRango().ok ? 'text-emerald-400' : 'text-red-400'}`}>{estadoRegaloRango().texto}</p>
          )}
        </div>
      )}

      {clave === 'regalo_cada' && (
        <div className="space-y-3">
          <h3 className={titulo}>{regaloTipo === 'rango' ? '¿Cada cuántas cartas pagadas regala una?' : '¿Cada cuántos cartones pagados regala uno?'}</h3>
          <p className={ayuda}>Por ejemplo, escriba 3 para regalar uno por cada 3 pagados.</p>
          <input
            type="number" inputMode="numeric" min="1" step="1" className={campoGrande}
            value={regaloTipo === 'rango' ? form.regalo_cada : form.regalo_compra_cantidad}
            onChange={(e) => setForm({ ...form, [regaloTipo === 'rango' ? 'regalo_cada' : 'regalo_compra_cantidad']: e.target.value })}
            placeholder="Ej: 3" autoFocus
          />
          {regaloTipo === 'catalogo' && (
            <div>
              <div className="text-lg font-bold text-slate-300 mb-1 text-center">¿Cuántos regalos en total? (si no sabe, déjelo vacío)</div>
              <input type="number" inputMode="numeric" min="1" step="1" className={campoGrande} value={form.regalo_cantidad_total} onChange={(e) => setForm({ ...form, regalo_cantidad_total: e.target.value })} placeholder={catRegalo ? `Todos (${catRegalo.total_imagenes})` : 'Todos'} />
            </div>
          )}
        </div>
      )}

      {clave === 'regalo_cantidad' && (
        <div className="space-y-3">
          <h3 className={titulo}>¿Cuántos cartones de regalo?</h3>
          <p className={ayuda}>Son los que siguen a los de venta: si vende del {desdeNum} al {cantidad}, el primer regalo es el {cantidad + 1}. Escriba 0 si no hay regalos.</p>
          <input type="number" inputMode="numeric" min="0" step="1" className={campoGrande} value={form.cantidad_regalos} onChange={(e) => setForm({ ...form, cantidad_regalos: e.target.value })} placeholder="0" autoFocus />
          <div className="grid grid-cols-2 gap-3">
            <Button variant="ghost" className="py-3 text-lg" onClick={() => setForm({ ...form, cantidad_regalos: 0 })}>Ninguno</Button>
            <Button variant="ghost" className="py-3 text-lg" onClick={() => setForm({ ...form, cantidad_regalos: 10 })}>10 regalos</Button>
          </div>
        </div>
      )}

      {clave === 'oculto' && (
        <SiNo
          campo="oculto"
          emoji="🙈"
          pregunta="¿Crearlo desactivado?"
          ayudaTexto="Desactivado, los jugadores no lo ven ni pueden comprar, pero usted sí puede asignarle cartones. Lo activa cuando quiera."
        />
      )}

      {clave === 'resumen' && (
        <div className="space-y-3">
          <h3 className={titulo}>Revise que todo esté bien</h3>
          <p className={ayuda}>Si algo no está bien, toque "Cambiar". Si todo está bien, toque el botón verde.</p>
          <div className="grid grid-cols-2 gap-2">
          {tieneNombre && fila('Nombre', form.nombre || '(sin nombre)', 'nombre')}
          {'fecha_hora' in form && fila('Día y hora', textoFecha(), 'fecha', true)}
          {tieneCatalogo && fila('Cartones', catalogo ? `${catalogo.nombre} (color ${catalogo.color})` : '—', 'catalogo', true)}
          {tieneColor && fila('Color', form.color, 'color')}
          {tieneCombos && fila('Venta', Number(form.tipo_venta) === 1 ? '1 cartón' : `Combo de ${form.tipo_venta} cartones`, 'combos')}
          {fila('Cantidad a vender', `${cantidad} ${unidad} (del ${desdeNum} al ${cantidad})`, 'cantidad')}
          {fila(combo ? 'Precio de cada combo' : 'Precio de cada cartón', `Bs ${form.costo}`, 'costo')}
          {tieneGanancia && fila('Su ganancia', `${form.porcentaje_ganancia}%`, 'ganancia')}
          {tieneModo && fila('Premios', textoModo, 'modo')}
          {fila('Figuras', etiquetasFiguras.join(', ') || '—', 'figuras', true)}
          {tieneMatador && fila('Número del Matador', numeroMatador, 'matador')}
          {textoPremiosFig && fila('Premio de cada figura', textoPremiosFig, 'premios_fig', true)}
          {regaloTipo === 'catalogo' && fila('Regalos', form.regalo_activo ? `Sí: 1 cada ${form.regalo_compra_cantidad} pagados${catRegalo ? ` (${catRegalo.nombre})` : ''}` : 'No', 'regalo', true)}
          {regaloTipo === 'rango' && fila('Regalos', form.regalo_activo ? `Sí: de la carta ${form.regalo_desde} a la ${form.regalo_hasta}, 1 cada ${form.regalo_cada} pagadas` : 'No', 'regalo', true)}
          {regaloTipo === 'cantidad' && fila('Regalos', Number(form.cantidad_regalos) > 0 ? `${form.cantidad_regalos} cartones (del ${cantidad + 1} al ${cantidad + Number(form.cantidad_regalos)})` : 'Ninguno', 'regalo_cantidad')}
          {tieneOculto && fila('Visible para los jugadores', form.oculto ? 'No (desactivado)' : 'Sí', 'oculto')}
          {tienePagoPropio && fila('Tiempo para pagar', form.minutos_pago ? textoMinutosPago(form.minutos_pago) : 'El general de Configuración', 'tiempo_pago')}
          </div>
        </div>
      )}

      {(aviso || error) && (
        <div className="mt-3 text-lg font-bold text-red-300 bg-red-500/10 border-2 border-red-500/40 rounded-xl px-4 py-3 text-center">{aviso || error}</div>
      )}
      </CuerpoAjustado>

      {!esSiNo && (
        <div className="flex gap-3 pt-1 shrink-0">
          {indice > 0 ? (
            <Button variant="ghost" className="flex-1 py-4 sm:py-5 text-xl sm:text-2xl rounded-2xl" onClick={atras}>← Atrás</Button>
          ) : (
            <Button variant="ghost" className="flex-1 py-4 sm:py-5 text-xl sm:text-2xl rounded-2xl" onClick={onCancelar}>Cancelar</Button>
          )}
          {ultimo ? (
            <Button variant="success" className="flex-[2] py-4 sm:py-5 text-xl sm:text-2xl rounded-2xl" disabled={creando} onClick={onCrear}>{creando ? 'Creando…' : '✅ Crear sorteo'}</Button>
          ) : (
            <Button className="flex-[2] py-4 sm:py-5 text-xl sm:text-2xl rounded-2xl" disabled={sinOpciones} onClick={siguiente}>Siguiente →</Button>
          )}
        </div>
      )}
      {esSiNo && (
        <div className="flex gap-3 pt-1 shrink-0">
          <Button variant="ghost" className="flex-1 py-3 sm:py-4 text-lg sm:text-xl rounded-2xl" onClick={atras}>← Atrás</Button>
          <Button variant="ghost" className="flex-1 py-3 sm:py-4 text-lg sm:text-xl rounded-2xl" onClick={onCancelar}>Cancelar</Button>
        </div>
      )}
    </div>
  );
}

function AdminSorteos() {
  const [creando, setCreando] = useState(false);
  const [sorteos, setSorteos] = useState([]);
  const [patrones, setPatrones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [panelId, setPanelId] = useState(() => { const p = window.__abrirSorteoPendiente || null; window.__abrirSorteoPendiente = null; return p; });
  useEffect(() => {
    const abrir = (e) => { window.__abrirSorteoPendiente = null; setPanelId(e.detail); };
    window.addEventListener('abrir-panel-sorteo', abrir);
    return () => window.removeEventListener('abrir-panel-sorteo', abrir);
  }, []);
  const [error, setError] = useState('');
  const [showEditorFigura, setShowEditorFigura] = useState(false);

  // Sin % de ganancia y la venta siempre abierta. Premios: monto fijo en Bs por figura (el asistente pregunta
  // cuánto gana cada figura después de elegirlas).
  const emptyForm = { rango_desde: 1, rango_hasta: 100, color: 'Morado', tipo_venta: 1, costo: 1, modo_premio: 'monto_fijo', figuras: [], encabezado_auto: true, regalo_activo: false, regalo_desde: '', regalo_hasta: '', regalo_cada: '', minutos_pago: '' };
  const [form, setForm] = useState(emptyForm);

  function toggleFigura(key) {
    setForm((f) => {
      const existe = f.figuras.some((x) => x.patron === key);
      const nuevo = f.modo_premio === 'monto_fijo' ? { patron: key, monto: 0 } : f.modo_premio === 'sin_premio' ? { patron: key } : { patron: key, porcentaje: 0 };
      let figuras = existe ? f.figuras.filter((x) => x.patron !== key) : [...f.figuras, nuevo];
      if (f.modo_premio === 'porcentaje') {
        const n = figuras.length;
        if (n) {
          const base = +(100 / n).toFixed(2);
          figuras = figuras.map((x, i) => ({ ...x, porcentaje: i === n - 1 ? +(100 - base * (n - 1)).toFixed(2) : base }));
        }
      }
      return { ...f, figuras };
    });
  }

  function setFiguraPorcentaje(key, value) {
    setForm((f) => ({ ...f, figuras: f.figuras.map((x) => (x.patron === key ? { ...x, porcentaje: value } : x)) }));
  }

  function setFiguraMonto(key, value) {
    setForm((f) => ({ ...f, figuras: f.figuras.map((x) => (x.patron === key ? { ...x, monto: value } : x)) }));
  }

  // Al cambiar de modo, conserva las figuras elegidas pero reacomoda sus
  // montos/porcentajes al nuevo modo (no se puede mezclar % con Bs fijos).
  function cambiarModoPremio(nuevoModo) {
    setForm((f) => {
      const claves = f.figuras.map((x) => x.patron);
      let figuras;
      if (nuevoModo === 'porcentaje') {
        const n = claves.length;
        const base = n ? +(100 / n).toFixed(2) : 0;
        figuras = claves.map((p, i) => ({ patron: p, porcentaje: i === n - 1 ? +(100 - base * (n - 1)).toFixed(2) : base }));
      } else if (nuevoModo === 'monto_fijo') {
        figuras = claves.map((p) => ({ patron: p, monto: 0 }));
      } else {
        figuras = claves.map((p) => ({ patron: p }));
      }
      return { ...f, modo_premio: nuevoModo, figuras };
    });
  }

  function load() {
    setLoading(true);
    Promise.all([apiFetch('/sorteos'), apiFetch('/sorteos/patrones')])
      .then(([s, p]) => { setSorteos(s.sorteos); setPatrones(p.patrones); })
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  // Sincronización absoluta: refresca la lista sola ante cualquier cambio
  // (creación, edición, cambio de estatus, o ventas de otros jugadores).
  useEffect(() => {
    socket.on('sorteos-cambio', load);
    return () => socket.off('sorteos-cambio', load);
  }, []);

  // El rango representa cuántos combos/grupos de venta hay, no cartones físicos:
  // con combo x4, un rango de "100" son en realidad 100 grupos de 4 = 400 cartones físicos.
  const grupos = Math.max(0, (parseInt(form.rango_hasta) || 0) - (parseInt(form.rango_desde) || 0) + 1);
  const total = grupos * (form.tipo_venta || 1);
  const gananciaMax = +(grupos * form.costo * (form.porcentaje_ganancia / 100)).toFixed(2);
  const premioMax = +(grupos * form.costo * (1 - form.porcentaje_ganancia / 100)).toFixed(2);
  const sumaPorcentaje = +form.figuras.reduce((s, f) => s + (Number(f.porcentaje) || 0), 0).toFixed(2);
  const totalMontoFijo = +form.figuras.reduce((s, f) => s + (Number(f.monto) || 0), 0).toFixed(2);
  const faltaMonto = form.modo_premio === 'monto_fijo' && form.figuras.some((f) => !(Number(f.monto) > 0));

  async function crearSorteo(e) {
    if (e && e.preventDefault) e.preventDefault();
    setError('');
    if (!form.figuras.length) { setError('Elige al menos una figura.'); return; }
    if (form.modo_premio === 'porcentaje' && sumaPorcentaje !== 100) {
      setError(`El % de las figuras debe sumar 100 (suma actual: ${sumaPorcentaje}).`);
      return;
    }
    if (form.modo_premio === 'monto_fijo' && faltaMonto) {
      setError('Cada figura debe tener un monto en Bs mayor a 0.');
      return;
    }
    const patronesElegidos = new Set(form.figuras.map((f) => f.patron));
    for (const f of form.figuras) {
      const base = DEPENDENCIAS_FIGURAS[f.patron];
      if (base && !patronesElegidos.has(base)) {
        setError(`Para jugar "${patrones.find((p) => p.key === f.patron)?.label || f.patron}" primero debes elegir "${patrones.find((p) => p.key === base)?.label || base}".`);
        return;
      }
    }
    try {
      await apiFetch('/sorteos', { method: 'POST', body: JSON.stringify({ ...form, fecha_hora: form.fecha_hora || new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 16), porcentaje_ganancia: 0, ventas_habilitadas: true }) });
      setShowForm(false);
      setForm(emptyForm);
      load();
    } catch (e) { setError(e.message); }
  }

  async function eliminar(id) {
    if (!confirm('¿Eliminar este sorteo y sus cartones asociados?')) return;
    try {
      try {
        await apiFetch('/sorteos/' + id, { method: 'DELETE' });
      } catch (e) {
        // Partida en juego con números cantados: el servidor pide una confirmación extra antes de borrarla.
        if (e.status !== 409) throw e;
        if (!confirm(`⚠️ ${e.message}\n\nEsto NO se puede deshacer. ¿Eliminar de todos modos?`)) return;
        await apiFetch('/sorteos/' + id + '?forzar=1', { method: 'DELETE' });
      }
    } catch (e) { alert(e.message); return; }
    load();
  }

  async function borrarFigura(key) {
    if (!confirm('¿Eliminar esta figura personalizada?')) return;
    const id = key.replace('custom_', '');
    await apiFetch('/patrones-personalizados/' + id, { method: 'DELETE' });
    setForm((f) => ({ ...f, figuras: f.figuras.filter((x) => x.patron !== key) }));
    load();
  }

  if (panelId) return <SorteoDrawPanel sorteoId={panelId} onClose={() => { setPanelId(null); load(); }} />;

  function alCrearFigura(patron) {
    setPatrones((prev) => [...prev, patron]);
    toggleFigura(patron.key);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-violet-100">Sorteos</h2>
        <Button onClick={() => { setForm(emptyForm); setError(''); setShowForm(true); }}>+ Crear Sorteo</Button>
      </div>

      {showForm && (
        <MarcoAsistente onCerrar={() => { setShowForm(false); setError(''); }}>
          <AsistenteSorteo
            form={form}
            setForm={setForm}
            patrones={patrones}
            toggleFigura={toggleFigura}
            setFiguraPorcentaje={setFiguraPorcentaje}
            setFiguraMonto={setFiguraMonto}
            onCrearFigura={() => setShowEditorFigura(true)}
            onCancelar={() => { setShowForm(false); setForm(emptyForm); setError(''); }}
            onCrear={async () => { setCreando(true); try { await crearSorteo(); } finally { setCreando(false); } }}
            error={error}
            creando={creando}
          />
        </MarcoAsistente>
      )}

      {showEditorFigura && (
        <CustomPatternEditor onClose={() => setShowEditorFigura(false)} onCreated={alCrearFigura} />
      )}

      {loading ? <Spinner /> : (
        <>
          {/* Tabla completa — solo en pantallas anchas (sm+). En celular se
              lee mejor como tarjetas apiladas (ver bloque de abajo) que
              forzando scroll horizontal para ver las 11 columnas. */}
          <Card className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-400 border-b border-slate-800">
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Nombre</th>
                  <th className="py-2 pr-3">Fecha</th>
                  <th className="py-2 pr-3">Color</th>
                  <th className="py-2 pr-3">Figura</th>
                  <th className="py-2 pr-3">Venta</th>
                  <th className="py-2 pr-3">Costo</th>
                  <th className="py-2 pr-3">Vendidos</th>
                  <th className="py-2 pr-3">Tu Ganancia</th>
                  <th className="py-2 pr-3">Premio Acum.</th>
                  <th className="py-2 pr-3">Estatus</th>
                  <th className="py-2 pr-3">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {sorteos.map((s) => {
                  return (
                    <tr key={s.id} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                      <td className="py-2 pr-3 text-slate-400">#{s.id}</td>
                      <td className="py-2 pr-3">{s.nombre || <span className="text-slate-600">—</span>}</td>
                      <td className="py-2 pr-3">{s.fecha_hora?.replace('T', ' ')}</td>
                      <td className="py-2 pr-3"><Badge>{s.color}</Badge></td>
                      <td className="py-2 pr-3">
                        <div className="flex flex-col gap-1">
                          {(s.figuras || []).map((f) => (
                            <div key={f.patron} className="flex items-center gap-1.5">
                              <PatternGrid mask={patrones.find((p) => p.key === f.patron)?.preview} size={8} badge={badgeDePatron(f.patron)} />
                              <span className="text-xs text-slate-400">
                                {f.label} ({s.modo_premio === 'monto_fijo' ? money(f.monto) : s.modo_premio === 'sin_premio' ? 'sin monto' : `hasta ${money(f.premioMax)}`}){f.ganada ? ' ✅' : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="py-2 pr-3">{s.tipo_venta === 1 ? '1 Cartón' : `Combo x${s.tipo_venta}`}</td>
                      <td className="py-2 pr-3">{money(s.costo)}</td>
                      <td className="py-2 pr-3">{s.vendidos}/{s.totalCartones}</td>
                      <td className="py-2 pr-3 text-emerald-400 font-semibold">{money(s.gananciaActual)}</td>
                      <td className="py-2 pr-3 text-violet-300 font-semibold">{money(s.premioAcumulado)}</td>
                      <td className="py-2 pr-3">
                        <Badge tone={s.estatus === 'activo' ? 'green' : s.estatus === 'en_juego' ? 'yellow' : s.estatus === 'pausado' ? 'red' : 'gray'}>{s.estatus}</Badge>
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex gap-1">
                          <Button variant="ghost" onClick={() => setPanelId(s.id)}>📋 Gestionar</Button>
                          <Button variant="danger" onClick={() => eliminar(s.id)}>🗑️</Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!sorteos.length && <tr><td colSpan="12" className="text-center py-10"><div className="max-w-xl mx-auto space-y-3"><div className="text-5xl">📋</div><p className="text-xl sm:text-2xl font-extrabold text-slate-100">Para gestionar la lista de WhatsApp primero hay que crear el sorteo.</p><p className="text-base sm:text-lg text-slate-400">Toque el botón <b className="text-slate-200">«+ Crear Sorteo»</b> y conteste las preguntas. Cuando termine, aquí aparecerá el sorteo y podrá ver su lista de WhatsApp.</p></div></td></tr>}
              </tbody>
            </table>
          </Card>

          {/* Tarjetas — solo en celular (debajo de sm). Mismos datos que la
              tabla de arriba, apilados en vez de en columnas, para no
              necesitar scroll horizontal. */}
          <div className="sm:hidden space-y-3">
            {sorteos.map((s) => (
              <Card key={s.id} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 text-sm">#{s.id}</span>
                    <Badge>{s.color}</Badge>
                  </div>
                  <Badge tone={s.estatus === 'activo' ? 'green' : s.estatus === 'en_juego' ? 'yellow' : s.estatus === 'pausado' ? 'red' : 'gray'}>{s.estatus}</Badge>
                </div>
                {s.nombre && <div className="font-bold text-slate-100">{s.nombre}</div>}
                <div className="text-xs text-slate-400">{s.fecha_hora?.replace('T', ' ')}</div>
                <div className="flex flex-col gap-1">
                  {(s.figuras || []).map((f) => (
                    <div key={f.patron} className="flex items-center gap-1.5">
                      <PatternGrid mask={patrones.find((p) => p.key === f.patron)?.preview} size={8} badge={badgeDePatron(f.patron)} />
                      <span className="text-xs text-slate-400">
                        {f.label} ({s.modo_premio === 'monto_fijo' ? money(f.monto) : s.modo_premio === 'sin_premio' ? 'sin monto' : `hasta ${money(f.premioMax)}`}){f.ganada ? ' ✅' : ''}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm pt-2 border-t border-slate-700/50">
                  <div><span className="text-slate-500 text-xs block">Venta</span>{s.tipo_venta === 1 ? '1 Cartón' : `Combo x${s.tipo_venta}`}</div>
                  <div><span className="text-slate-500 text-xs block">Costo</span>{money(s.costo)}</div>
                  <div><span className="text-slate-500 text-xs block">Vendidos</span>{s.vendidos}/{s.totalCartones}</div>
                  <div><span className="text-slate-500 text-xs block">Tu Ganancia</span><span className="text-emerald-400 font-semibold">{money(s.gananciaActual)}</span></div>
                  <div className="col-span-2"><span className="text-slate-500 text-xs block">Premio Acumulado</span><span className="text-violet-300 font-semibold">{money(s.premioAcumulado)}</span></div>
                </div>
                <div className="flex gap-2 pt-1">
                  <Button variant="ghost" className="flex-1" onClick={() => setPanelId(s.id)}>📋 Gestionar</Button>
                  <Button variant="danger" onClick={() => eliminar(s.id)}>🗑️</Button>
                </div>
              </Card>
            ))}
            {!sorteos.length && <Card className="text-center py-8"><div className="space-y-3"><div className="text-5xl">📋</div><p className="text-xl sm:text-2xl font-extrabold text-slate-100">Para gestionar la lista de WhatsApp primero hay que crear el sorteo.</p><p className="text-base sm:text-lg text-slate-400">Toque el botón <b className="text-slate-200">«+ Crear Sorteo»</b> y conteste las preguntas. Cuando termine, aquí aparecerá el sorteo y podrá ver su lista de WhatsApp.</p></div></Card>}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// PANEL SORTEADOR AUTOMATIZADO (en vivo, vía WebSockets)
// ---------------------------------------------------------------------------
// ===========================================================================
// ASIGNACIÓN DE CARTAS POR EL ADMIN
// ===========================================================================
// Además de que el jugador compra solo, el admin puede asignarle cartas (por
// WhatsApp, en persona...) y le aparecen solas en "Mis Cartones".
const ASIGNA_ADMIN = false; // aquí el jugador compra solo (el admin además puede asignar)

// "1-5, 9, 12" -> [1,2,3,4,5,9,12]. Acepta comas, espacios, punto y coma y
// rangos con guion. Tope de 1000 por rango para que un typo no cuelgue la página.
function expandirNumeros(texto) {
  const out = new Set();
  String(texto || '').split(/[\s,;]+/).filter(Boolean).forEach((tok) => {
    const r = tok.match(/^(\d+)[-–—](\d+)$/);
    if (r) {
      let a = parseInt(r[1], 10);
      let b = parseInt(r[2], 10);
      if (a > b) [a, b] = [b, a];
      for (let n = a; n <= Math.min(b, a + 1000); n++) out.add(n);
    } else if (/^\d+$/.test(tok)) {
      out.add(parseInt(tok, 10));
    }
  });
  return [...out].sort((x, y) => x - y);
}

// Configuración de las cartas de regalo de un sorteo ya creado: activar, rango reservado
// y cada cuántas cartas pagadas se regala una. Ver backend/regalos.js.
function RegalosSorteo({ sorteo, sorteoId, onCambio }) {
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState({ activo: false, desde: '', hasta: '', cada: '' });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  function abrirEdicion() {
    setForm({
      activo: !!sorteo.regalo_activo,
      desde: sorteo.regalo_desde ?? '',
      hasta: sorteo.regalo_hasta ?? '',
      cada: sorteo.regalo_cada ?? '',
    });
    setError('');
    setEditando(true);
  }
  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      await apiFetch('/sorteos/' + sorteoId, { method: 'PUT', body: JSON.stringify({ regalo_activo: form.activo ? 1 : 0, regalo_desde: form.desde, regalo_hasta: form.hasta, regalo_cada: form.cada }) });
      setEditando(false);
      if (onCambio) onCambio();
    } catch (e) { setError(e.message); }
    setGuardando(false);
  }

  const activo = !!sorteo.regalo_activo;
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-violet-100">🎁 Cartas de regalo</h3>
        {!editando && <Button variant="ghost" className="!px-3 !py-1 !text-xs" onClick={abrirEdicion}>✏️ {activo ? 'Editar' : 'Activar'}</Button>}
      </div>
      {!editando && (activo ? (
        <div className="text-sm text-slate-300 space-y-1">
          <div>Cartas <b className="text-violet-200">{sorteo.regalo_desde} a {sorteo.regalo_hasta}</b> reservadas para regalo · <b className="text-violet-200">1 regalo por cada {sorteo.regalo_cada}</b> cartas pagadas.</div>
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone="green">Regaladas: {sorteo.regaloEntregadas} de {sorteo.regaloTotal}</Badge>
            <Badge tone="gray">Libres para regalar: {sorteo.regaloLibres}</Badge>
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-500">Este sorteo no tiene cartas de regalo. Actívalas para reservar un rango de cartas y regalar 1 por cada N pagadas.</p>
      ))}
      {editando && (
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" className="accent-bingoaccent" checked={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.checked })} />
            Activar cartas de regalo
          </label>
          {form.activo && (
            <div className="grid grid-cols-3 gap-3">
              <div><Label>Desde la carta</Label><Input type="number" min="1" value={form.desde} onChange={(e) => setForm({ ...form, desde: e.target.value })} /></div>
              <div><Label>Hasta la carta</Label><Input type="number" min="1" value={form.hasta} onChange={(e) => setForm({ ...form, hasta: e.target.value })} /></div>
              <div><Label>1 regalo por cada</Label><Input type="number" min="1" value={form.cada} onChange={(e) => setForm({ ...form, cada: e.target.value })} /><p className="text-[11px] text-slate-500 mt-0.5">cartas pagadas</p></div>
            </div>
          )}
          <p className="text-xs text-slate-500">Lo normal es un rango aparte de las cartas a la venta (se crean las que falten). Al achicarlo se quitan las libres que sobran, nunca las ya entregadas. Si bajas el "cada cuántas", quien ya tenía cartas pagadas recibe lo que le faltaba.</p>
          {error && <div className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</div>}
          <div className="flex gap-2">
            <Button variant="success" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando...' : 'Guardar'}</Button>
            <Button variant="ghost" onClick={() => setEditando(false)}>Cancelar</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// "María Pérez 5, 9, 12-14" -> { nombre: 'María Pérez', numeros: [5, 9, 12, 13, 14] }.
// Lo que va al final y son números (o rangos) son las cartas; lo anterior es el nombre.
function parsearEntrada(texto) {
  const tokens = String(texto || '').trim().split(/[\s,;]+/).filter(Boolean);
  const esNumero = (t) => /^\d+$/.test(t) || /^\d+[-–—]\d+$/.test(t);
  let i = tokens.length;
  while (i > 0 && esNumero(tokens[i - 1])) i--;
  return { nombre: tokens.slice(0, i).join(' '), numeros: expandirNumeros(tokens.slice(i).join(' ')) };
}

// Para comparar nombres sin acentos ni mayúsculas (igual que el servidor, nombres.js).
function normalizarNombre(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Asignación guiada de cartones (admin): elegir a la persona (o registrarla), las cartas (por número o al azar),
// si ya pagó o queda pendiente y, opcionalmente, subir el "capture" del pago con los últimos 4 dígitos de la referencia.
// Con comprobante y "pendiente" la compra aparece en "Compras por verificar"; con "pagado" queda verificada.
function AsignarCartonesModal({ sorteo, sorteoId, onClose, onCambio }) {
  const [busca, setBusca] = useState('');
  const [resultados, setResultados] = useState([]);
  const [persona, setPersona] = useState(null); // { id, nombre, whatsapp }
  const [nueva, setNueva] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [wsNuevo, setWsNuevo] = useState('');
  const [modo, setModo] = useState('numeros'); // 'numeros' | 'azar'
  const [numerosTxt, setNumerosTxt] = useState('');
  const [cantidad, setCantidad] = useState('1');
  const [pagado, setPagado] = useState(true);
  const [archivo, setArchivo] = useState(null);
  const [vistaArchivo, setVistaArchivo] = useState('');
  const [referencia, setReferencia] = useState('');
  const [libres, setLibres] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState(null);

  const nums = useMemo(() => expandirNumeros(numerosTxt), [numerosTxt]);
  const cuantas = modo === 'azar' ? Math.max(0, parseInt(cantidad, 10) || 0) : nums.length;

  useEffect(() => {
    if (persona || nueva) return undefined;
    const t = setTimeout(() => {
      apiFetch(`/jugadores?q=${encodeURIComponent(busca.trim())}`).then((d) => setResultados(d.jugadores.slice(0, 8))).catch(() => setResultados([]));
    }, 200);
    return () => clearTimeout(t);
  }, [busca, persona, nueva]);

  useEffect(() => {
    apiFetch('/cartones/disponibles/' + sorteoId).then((d) => {
      const porGrupo = new Map();
      d.cartones.forEach((c) => {
        const g = c.grupo != null ? c.grupo : c.numero;
        porGrupo.set(g, (porGrupo.get(g) ?? true) && c.estado === 'disponible');
      });
      const rd = sorteo?.regalo_activo ? sorteo.regalo_desde : null;
      const rh = sorteo?.regalo_activo ? sorteo.regalo_hasta : null;
      setLibres([...porGrupo.entries()].filter(([n, libre]) => libre && !(rd != null && n >= rd && n <= rh)).length);
    }).catch(() => setLibres(null));
  }, [sorteoId]);

  useEffect(() => {
    if (!archivo || !/^image\//.test(archivo.type)) { setVistaArchivo(''); return undefined; }
    const url = URL.createObjectURL(archivo);
    setVistaArchivo(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  const total = +(cuantas * (sorteo?.costo || 0)).toFixed(2);

  async function asignar() {
    setError('');
    if (!persona && !(nueva && nombreNuevo.trim())) return setError('Elige a la persona o regístrala con su nombre.');
    if (nueva && wsNuevo && !/^\d{10,15}$/.test(wsNuevo)) return setError('El WhatsApp debe tener entre 10 y 15 dígitos, solo números (con el código del país si no es de Venezuela, ej: 573001234567).');
    if (!cuantas) return setError(modo === 'azar' ? 'Indica cuántas cartas asignar al azar.' : 'Escribe al menos un número de carta (ej: 5, 9, 12-14).');
    if (referencia && referencia.length !== 4) return setError('La referencia son los últimos 4 dígitos del pago.');
    setEnviando(true);
    try {
      const fd = new FormData();
      fd.append('sorteo_id', sorteoId);
      if (persona) fd.append('jugador_id', persona.id);
      else { fd.append('nombre', nombreNuevo.trim()); if (wsNuevo) fd.append('whatsapp', wsNuevo); }
      if (modo === 'azar') fd.append('cantidad', String(cuantas)); else fd.append('numeros', nums.join(','));
      fd.append('pagado', pagado ? 'true' : 'false');
      if (referencia) fd.append('referencia', referencia);
      if (archivo) fd.append('comprobante', await reducirImagen(archivo));
      const d = await apiFetch('/ventas/apartar', { method: 'POST', body: fd });
      setResultado(d);
      if (onCambio) onCambio();
    } catch (e) { setError(e.message); }
    setEnviando(false);
  }

  function otra() {
    setResultado(null); setPersona(null); setNueva(false); setBusca(''); setNombreNuevo(''); setWsNuevo('');
    setNumerosTxt(''); setArchivo(null); setReferencia(''); setError('');
  }

  if (resultado) {
    return (
      <Modal title="✅ Cartones asignados" onClose={onClose}>
        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 px-3 py-2">
            {resultado.pagado ? 'Asignadas y pagadas' : 'Apartadas (pendientes de pago)'} para <b>{resultado.jugador.nombre}</b>{resultado.jugadorCreado ? ' (persona nueva)' : ''}:
            {' '}<b>{resultado.apartadas.join(', ') || '—'}</b> · {money(resultado.monto)}
          </div>
          {resultado.comprobante && (
            <div className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-slate-300">
              🧾 Comprobante guardado{resultado.pagado ? ' (se borra solo a las 24 h).' : ': la compra quedó en "Compras por verificar" para que confirmes el pago.'}
            </div>
          )}
          {resultado.comprobanteError && <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 px-3 py-2">⚠️ {resultado.comprobanteError}</div>}
          {resultado.regalosAutomaticos && resultado.regalosAutomaticos.length > 0 && <div className="rounded-lg border border-violet-500/40 bg-violet-500/10 text-violet-200 px-3 py-2">🎁 ¡Regalo automático! Recibe la carta {resultado.regalosAutomaticos.join(', ')}</div>}
          <div className="flex gap-2 pt-1">
            <Button className="flex-1" onClick={otra}>➕ Asignar a otra persona</Button>
            <Button className="flex-1" variant="ghost" onClick={onClose}>Cerrar</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="➕ Asignar cartones" onClose={onClose}>
      <div className="space-y-4">
        {/* 1. Persona */}
        <div>
          <Label>1. ¿A quién?</Label>
          {persona ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-bingoaccent/50 bg-slate-800/70 px-3 py-2">
              <div><div className="font-semibold text-slate-100">{persona.nombre}</div><div className="text-xs text-slate-400">{persona.whatsapp || 'sin WhatsApp'}</div></div>
              <button type="button" onClick={() => { setPersona(null); setBusca(''); }} className="text-xs text-bingoaccent hover:underline">Cambiar</button>
            </div>
          ) : nueva ? (
            <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-800/40 p-3">
              <Input placeholder="Nombre de la persona nueva" value={nombreNuevo} onChange={(e) => setNombreNuevo(e.target.value)} />
              <Input inputMode="numeric" placeholder="WhatsApp (opcional; fuera de Venezuela, con código: 573001234567)" value={wsNuevo} onChange={(e) => setWsNuevo(e.target.value.replace(/\D/g, '').slice(0, 15))} />
              <button type="button" onClick={() => setNueva(false)} className="text-xs text-bingoaccent hover:underline">← Buscar entre los ya registrados</button>
            </div>
          ) : (
            <div className="space-y-2">
              <Input placeholder="🔎 Buscar por nombre o WhatsApp..." value={busca} onChange={(e) => setBusca(e.target.value)} />
              <div className="max-h-40 overflow-y-auto space-y-1">
                {resultados.map((j) => (
                  <button key={j.id} type="button" onClick={() => setPersona({ id: j.id, nombre: j.nombre, whatsapp: j.whatsapp })} className="w-full text-left flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-800/60 hover:border-bingoaccent px-3 py-1.5">
                    <span className="text-slate-100 text-sm">{j.nombre}</span>
                    <span className="text-xs text-slate-500">{j.whatsapp || ''}{j.cartones_activos ? ` · ${j.cartones_activos} cartón(es)` : ''}</span>
                  </button>
                ))}
                {!resultados.length && <div className="text-xs text-slate-500 px-1">No hay nadie con ese nombre.</div>}
              </div>
              <button type="button" onClick={() => { setNueva(true); setNombreNuevo(busca.trim()); }} className="text-xs text-bingoaccent hover:underline">➕ Registrar una persona nueva{busca.trim() ? ` ("${busca.trim()}")` : ''}</button>
            </div>
          )}
        </div>

        {/* 2. Cartas */}
        <div>
          <Label>2. ¿Qué cartones?</Label>
          <div className="flex gap-2 mb-2">
            <button type="button" onClick={() => setModo('numeros')} className={`flex-1 rounded-lg border px-3 py-1.5 text-sm ${modo === 'numeros' ? 'border-bingoaccent bg-bingopurple/30 text-white' : 'border-slate-700 bg-slate-800/60 text-slate-300'}`}>🔢 Por número</button>
            <button type="button" onClick={() => setModo('azar')} className={`flex-1 rounded-lg border px-3 py-1.5 text-sm ${modo === 'azar' ? 'border-bingoaccent bg-bingopurple/30 text-white' : 'border-slate-700 bg-slate-800/60 text-slate-300'}`}>🎲 Al azar</button>
          </div>
          {modo === 'numeros'
            ? <Input placeholder="Ej: 5, 9, 12-14" value={numerosTxt} onChange={(e) => setNumerosTxt(e.target.value)} />
            : <Input type="number" min="1" placeholder="¿Cuántos cartones?" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />}
          <div className="text-xs text-slate-500 mt-1">
            {libres != null && <>Libres para asignar: <b className="text-emerald-400">{libres}</b> · </>}
            {cuantas > 0 ? <>{cuantas} cartón(es) × {money(sorteo?.costo)} = <b className="text-slate-300">{money(total)}</b></> : 'Cada cartón cuenta 1 (aunque sea un combo de 4).'}
          </div>
        </div>

        {/* 3. Pago */}
        <div>
          <Label>3. Pago</Label>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPagado(true)} className={`flex-1 rounded-lg border px-3 py-1.5 text-sm ${pagado ? 'border-emerald-500 bg-emerald-600/30 text-white' : 'border-slate-700 bg-slate-800/60 text-slate-300'}`}>✅ Ya pagó</button>
            <button type="button" onClick={() => setPagado(false)} className={`flex-1 rounded-lg border px-3 py-1.5 text-sm ${!pagado ? 'border-amber-500 bg-amber-600/30 text-white' : 'border-slate-700 bg-slate-800/60 text-slate-300'}`}>🕐 Pendiente</button>
          </div>
        </div>

        {/* 4. Comprobante */}
        <div>
          <Label>4. Comprobante (opcional)</Label>
          <input type="file" accept="image/*,application/pdf" onChange={(e) => setArchivo(e.target.files[0] || null)} className="block w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-bingopurple/40 file:px-3 file:py-1.5 file:text-white" />
          {vistaArchivo && <img src={vistaArchivo} alt="Vista previa del comprobante" className="mt-2 max-h-40 rounded-lg border border-slate-700 object-contain" />}
          {archivo && !vistaArchivo && <div className="mt-1 text-xs text-slate-400">📄 {archivo.name}</div>}
          <Input className="mt-2" inputMode="numeric" maxLength={4} placeholder="🔢 Últimos 4 dígitos de la referencia (opcional)" value={referencia} onChange={(e) => setReferencia(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          <div className="text-xs text-slate-500 mt-1">{pagado ? 'Queda guardado en la compra como ya verificado.' : 'Con comprobante, la compra pasa a "Compras por verificar" para que confirmes el pago.'} Los comprobantes se borran a las 24 h.</div>
        </div>

        {error && <div className="text-sm rounded-lg px-3 py-2 border border-red-500/40 bg-red-500/10 text-red-200">❌ {error}</div>}
        <div className="flex gap-2">
          <Button className="flex-1" variant="success" onClick={asignar} disabled={enviando}>{enviando ? 'Asignando...' : (pagado ? '✅ Asignar como pagados' : '🕐 Asignar y dejar pendiente')}</Button>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        </div>
      </div>
    </Modal>
  );
}

// UN SOLO CAMPO para asignar y verificar pagos (como Bingo Pedro y Emily):
//   "María Pérez 5, 9, 12-14" + 🕐 Apartar  -> apartadas, pendientes de pago
//   "María Pérez 5, 9"        + ✅ Pagado   -> asignadas ya pagadas (y confirma el pago de las suyas que estaban apartadas)
//   "5, 9"                    + ✅ Pagado   -> confirma el pago de esas cartas
//   "María Pérez"             + ✅ Pagado   -> confirma el pago de TODAS las suyas
//   "5, 9" o "María Pérez"    + 🔓 Disponible -> las libera
function AsignarYVerificar({ sorteo, sorteoId, onCambio }) {
  const [entrada, setEntrada] = useState('');
  const [msg, setMsg] = useState(null); // { tipo: 'ok' | 'aviso' | 'error', texto }
  const [ocupado, setOcupado] = useState(false);
  const [cartas, setCartas] = useState(null); // [{ n, libre }] (null = cargando)
  const [verGrilla, setVerGrilla] = useState(false);
  const [parecidos, setParecidos] = useState([]);
  const [modalAsignar, setModalAsignar] = useState(false);
  // Persona elegida de la lista (por id): así, aunque haya dos con el mismo nombre, va a la correcta.
  const [elegido, setElegido] = useState(null); // { id, nombre }
  const [listaAbierta, setListaAbierta] = useState(false);

  const { nombre, numeros } = parsearEntrada(entrada);
  const libresSet = useMemo(() => new Set((cartas || []).filter((c) => c.libre).map((c) => c.n)), [cartas]);
  const regaloSet = useMemo(() => new Set((cartas || []).filter((c) => c.regalo).map((c) => c.n)), [cartas]);
  const libres = (cartas || []).filter((c) => c.libre && !c.regalo).length;
  const totalVenta = (cartas || []).filter((c) => !c.regalo).length;
  const regaloLibres = sorteo?.regaloLibres ?? 0; // viene de las estadísticas del sorteo

  // Una "carta" es el grupo de venta (en combo x4 son 4 cartones, en venta
  // individual grupo === numero). Está libre solo si todos sus cartones lo están.
  function cargarCartas() {
    apiFetch('/cartones/disponibles/' + sorteoId).then((d) => {
      const porGrupo = new Map();
      d.cartones.forEach((c) => {
        const g = c.grupo != null ? c.grupo : c.numero;
        porGrupo.set(g, (porGrupo.get(g) ?? true) && c.estado === 'disponible');
      });
      const rd = sorteo?.regalo_activo ? sorteo.regalo_desde : null;
      const rh = sorteo?.regalo_activo ? sorteo.regalo_hasta : null;
      setCartas([...porGrupo.entries()].sort((a, b) => a[0] - b[0]).map(([n, libre]) => ({ n, libre, regalo: rd != null && n >= rd && n <= rh })));
    }).catch(() => setCartas([]));
  }
  useEffect(() => {
    setCartas(null);
    cargarCartas();
    const alCambiar = conPausa((p) => { if (!p || p.sorteoId == sorteoId) cargarCartas(); });
    socket.on('cartones-actualizados', alCambiar);
    return () => { alCambiar.cancel(); socket.off('cartones-actualizados', alCambiar); };
  }, [sorteoId, sorteo?.regalo_activo, sorteo?.regalo_desde, sorteo?.regalo_hasta]);

  // Red de seguridad contra duplicados por un error de tipeo: mientras se
  // escribe el nombre, se muestran las personas ya registradas parecidas.
  useEffect(() => {
    if (!nombre) { setParecidos([]); return; }
    const t = setTimeout(() => {
      apiFetch(`/jugadores?q=${encodeURIComponent(nombre)}`)
        .then((d) => setParecidos(d.jugadores.slice(0, 30)))
        .catch(() => setParecidos([]));
    }, 250);
    return () => clearTimeout(t);
  }, [nombre]);
  // La persona elegida sigue valiendo mientras el nombre escrito sea el suyo; si se cambia el nombre, se suelta.
  const elegidoVigente = elegido && normalizarNombre(elegido.nombre) === normalizarNombre(nombre) ? elegido : null;
  const exactas = nombre ? parecidos.filter((j) => normalizarNombre(j.nombre) === normalizarNombre(nombre)) : [];
  const exacta = elegidoVigente || (exactas.length === 1 ? exactas[0] : null);
  const verLista = !!nombre && listaAbierta && !elegidoVigente && parecidos.length > 0;

  function elegirPersona(j) {
    setElegido({ id: j.id, nombre: j.nombre });
    setListaAbierta(false);
    setEntrada(`${j.nombre} ${numeros.join(', ')}`.trim() + (numeros.length ? '' : ' '));
  }
  const conPersona = () => (elegidoVigente ? { jugador_id: elegidoVigente.id } : {});
  function alternarCarta(n) {
    if (!libresSet.has(n)) return;
    const nuevas = numeros.includes(n) ? numeros.filter((x) => x !== n) : [...numeros, n].sort((a, b) => a - b);
    setEntrada(`${nombre} ${nuevas.join(', ')}`.trim());
  }

  const aviso = (texto) => setMsg({ tipo: 'aviso', texto });

  async function ejecutar(accion) {
    if (ocupado) return;
    const { nombre: nom, numeros: nums } = parsearEntrada(entrada);
    setMsg(null);
    const asignando = accion === 'apartar' || (accion === 'pagado' && nom && nums.length);
    if (asignando && !nums.length) return aviso('⚠️ Escribe al menos un número de carta después del nombre.');
    if (accion === 'apartar' && !nom) return aviso('⚠️ Para apartar, escribe el nombre antes de los números. Ej: María Pérez 5, 9, 12');
    if (accion === 'regalar' && !nom) return aviso('⚠️ Para regalar, escribe el nombre de la persona (y, si quieres una carta en particular, su número). Ej: María Pérez  o  María Pérez 97');
    if (!nums.length && !nom) return aviso('⚠️ Escribe un nombre con sus números (Ej: María Pérez 5, 9), solo números, o solo el nombre para aplicar a todas sus cartas.');
    setOcupado(true);
    try {
      let texto = '';
      let hayAviso = false;
      if (accion === 'regalar') {
        const d = await apiFetch('/ventas/regalar', { method: 'POST', body: JSON.stringify({ sorteo_id: sorteoId, nombre: nom, ...conPersona(), ...(nums.length ? { numeros: nums } : {}) }) });
        texto = `🎁 Regalo para ${d.jugador.nombre}${d.jugadorCreado ? ' (persona nueva)' : ''}: carta ${d.regaladas.join(', ')} (ya pagada)`;
      } else if (asignando) {
        const pagado = accion === 'pagado';
        const d = await apiFetch('/ventas/apartar', { method: 'POST', body: JSON.stringify({ sorteo_id: sorteoId, nombre: nom, ...conPersona(), numeros: nums, pagado, parcial: true }) });
        const partes = [];
        if (d.apartadas.length) partes.push(`${pagado ? '✅ Asignadas y pagadas' : '📌 Apartadas'} para ${d.jugador.nombre}${d.jugadorCreado ? ' (persona nueva)' : ''}: ${d.apartadas.join(', ')}`);
        if (d.pagadasPrevias.length) partes.push(`✅ Pago confirmado de: ${d.pagadasPrevias.join(', ')}`);
        if (d.regalosAutomaticos && d.regalosAutomaticos.length) partes.push(`🎁 ¡Regalo automático! ${d.jugador.nombre} recibe la carta ${d.regalosAutomaticos.join(', ')}`);
        if (d.reservadas && d.reservadas.length) { partes.push(`⚠️ Reservadas para regalo (usa 🎁 Regalar): ${d.reservadas.join(', ')}`); hayAviso = true; }
        if (d.ocupadas.length) { partes.push(`⚠️ Ya ocupadas por otra persona: ${d.ocupadas.join(', ')}`); hayAviso = true; }
        if (d.noExisten.length) { partes.push(`❌ No existen: ${d.noExisten.join(', ')}`); hayAviso = true; }
        texto = partes.join(' · ');
      } else if (accion === 'pagado') {
        const d = await apiFetch('/cartones/verificar-pago', { method: 'PUT', body: JSON.stringify({ sorteo_id: sorteoId, ...(nums.length ? { numeros: nums } : { nombre: nom }) }) });
        const partes = [];
        if (d.verificados.length) partes.push(`✅ Pago confirmado: ${d.verificados.join(', ')}`);
        if (d.yaPagados.length) partes.push(`ℹ️ Ya estaban pagadas: ${d.yaPagados.join(', ')}`);
        (d.regalosAutomaticos || []).forEach((g) => partes.push(`🎁 ¡Regalo automático! ${g.jugador} recibe la carta ${g.cartas.join(', ')}`));
        if (d.noApartados.length) { partes.push(`⚠️ No estaban apartadas: ${d.noApartados.join(', ')}`); hayAviso = true; }
        if (d.noEncontrados.length) { partes.push(`❌ No existen: ${d.noEncontrados.join(', ')}`); hayAviso = true; }
        texto = partes.join(' · ') || 'No se encontró nada para confirmar.';
        if (!d.verificados.length) hayAviso = true;
      } else {
        const d = await liberarCartasApi({ sorteo_id: sorteoId, ...(nums.length ? { numeros: nums } : { nombre: nom }) });
        texto = d.liberados.length ? `♻️ Liberadas: ${d.liberados.join(', ')}` : 'No se encontraron esas cartas.';
        if (d.noEncontrados && d.noEncontrados.length) { texto += ` · ❌ No existen: ${d.noEncontrados.join(', ')}`; hayAviso = true; }
        if (!d.liberados.length) hayAviso = true;
      }
      setMsg({ tipo: hayAviso ? 'aviso' : 'ok', texto });
      setEntrada('');
      cargarCartas();
      if (onCambio) onCambio();
    } catch (e) {
      setMsg({ tipo: 'error', texto: `❌ ${e.message}` });
      cargarCartas();
    }
    setOcupado(false);
  }

  async function liberarPendientes() {
    if (!confirm('¿Liberar todas las cartas apartadas que aún no han confirmado el pago?')) return;
    try {
      const d = await apiFetch(`/sorteos/${sorteoId}/liberar-pendientes`, { method: 'PUT' });
      setMsg({ tipo: 'ok', texto: `🧹 Se liberaron ${d.liberados} cartón(es) pendientes de pago.` });
      cargarCartas();
      if (onCambio) onCambio();
    } catch (e) { setMsg({ tipo: 'error', texto: `❌ ${e.message}` }); }
  }


  const colorMsg = msg && (msg.tipo === 'error' ? 'text-red-300 bg-red-500/10 border-red-500/30' : msg.tipo === 'aviso' ? 'text-amber-200 bg-amber-500/10 border-amber-500/30' : 'text-emerald-200 bg-emerald-500/10 border-emerald-500/30');
  return (
    <Card className="space-y-3">
      <h3 className="font-bold text-violet-100">🎟️ Asignar cartas y verificar pagos</h3>

      <div>
        <Label>Nombre y número(s) de carta</Label>
        <div className="relative">
          <Input
            value={entrada}
            onChange={(e) => { setEntrada(e.target.value); setListaAbierta(true); }}
            onFocus={() => setListaAbierta(true)}
            onBlur={() => setTimeout(() => setListaAbierta(false), 200)}
            onKeyDown={(e) => { if (e.key === 'Escape') setListaAbierta(false); if (e.key === 'Enter') ejecutar('apartar'); }}
            placeholder="Ej: María Pérez 5, 9, 12-14"
            autoComplete="off"
          />
          {/* Filtra entre TODAS las personas registradas mientras se escribe el nombre (también por WhatsApp). */}
          {verLista && (
            <div className="absolute left-0 right-0 top-full mt-1 z-40 max-h-72 overflow-y-auto rounded-xl border border-slate-600 bg-slate-900 shadow-2xl">
              <div className="px-3 py-1.5 text-[11px] text-slate-400 border-b border-slate-700">{parecidos.length >= 30 ? 'Primeras 30 coincidencias — escribe más para filtrar' : `${parecidos.length} persona(s) registrada(s)`} · toca para elegir</div>
              {parecidos.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => elegirPersona(j)}
                  className="w-full text-left px-3 py-2 flex items-center gap-2 hover:bg-slate-800 border-b border-slate-800 last:border-0"
                >
                  <span className="flex-1 min-w-0 truncate text-slate-100 font-semibold">{j.nombre}</span>
                  <span className="text-[11px] text-slate-400 shrink-0">{j.whatsapp ? `📱 …${String(j.whatsapp).slice(-4)}` : 'sin WhatsApp'}</span>
                  <span className="text-[11px] text-violet-300 shrink-0">{j.cartones_activos} cartón(es)</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="text-xs text-slate-500 mt-1.5">
          <b className="text-slate-400">Apartar</b> o <b className="text-slate-400">Pagado</b> con nombre y números — <span className="text-slate-400">María Pérez 5, 9</span> (Pagado la deja ya cobrada).{' '}
          Para confirmar el pago o <b className="text-slate-400">liberar</b> solo los números — <span className="text-slate-400">5, 9</span> — o <b className="text-slate-400">solo el nombre</b> para todas sus cartas. Rangos con guion: <span className="text-slate-400">5-9</span>. Con Enter aparta.{sorteo?.regalo_activo && <> <b className="text-violet-300">🎁 Regalar</b>: solo el nombre da la siguiente carta libre del rango de regalo; con un número, esa carta.</>}
        </p>
      </div>

      {nombre && exacta && <div className="text-xs text-emerald-300">✓ «{exacta.nombre}»{exacta.whatsapp ? ` (📱 …${String(exacta.whatsapp).slice(-4)})` : ''} ya existe: se le suman las cartas a esa misma persona.</div>}
      {nombre && !elegidoVigente && exactas.length > 1 && <div className="text-xs text-amber-300">⚠️ Hay {exactas.length} personas llamadas «{exactas[0].nombre}». Elige la correcta en la lista.</div>}
      {nombre && !exacta && !exactas.length && parecidos.length === 0 && <div className="text-xs text-slate-400">Nadie registrado con ese nombre: se registrará como persona nueva.</div>}

      <div className="flex flex-wrap gap-2">
        <Button className="flex-1 min-w-[140px]" onClick={() => ejecutar('apartar')} disabled={ocupado}>🕐 Apartar</Button>
        <Button className="flex-1 min-w-[140px]" variant="success" onClick={() => ejecutar('pagado')} disabled={ocupado}>✅ Pagado</Button>
        <Button className="flex-1 min-w-[140px]" variant="ghost" onClick={() => setModalAsignar(true)} disabled={ocupado}>🧾 Asignar con comprobante</Button>
        {sorteo?.regalo_activo ? <Button className="flex-1 min-w-[140px] !bg-violet-600/80 !text-white hover:!bg-violet-500 !border-violet-500" variant="ghost" onClick={() => ejecutar('regalar')} disabled={ocupado}>🎁 Regalar</Button> : null}
        <Button className="flex-1 min-w-[140px]" variant="ghost" onClick={() => ejecutar('liberar')} disabled={ocupado}>🔓 Disponible / Liberar</Button>
        <Button className="flex-1 min-w-[140px]" variant="danger" onClick={liberarPendientes} disabled={ocupado}>🧹 Liberar Pendientes</Button>
      </div>

      {msg && <div className={`text-sm rounded-lg px-3 py-2 border ${colorMsg}`}>{msg.texto}</div>}
      {modalAsignar && <AsignarCartonesModal sorteo={sorteo} sorteoId={sorteoId} onClose={() => setModalAsignar(false)} onCambio={() => { cargarCartas(); if (onCambio) onCambio(); }} />}

      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 border-t border-slate-700/50 pt-2">
        <span>{cartas ? <>Libres: <b className="text-emerald-400">{libres}</b> de {totalVenta}{sorteo?.regalo_activo && <> · 🎁 de regalo libres: <b className="text-violet-300">{regaloLibres}</b></>}</> : 'Cargando cartas...'}</span>
        <button type="button" onClick={() => setVerGrilla((v) => !v)} className="text-bingoaccent hover:underline">
          {verGrilla ? '▲ Ocultar cartas' : '🔢 Ver cartas libres y tocarlas para agregarlas'}
        </button>
      </div>
      {verGrilla && (
        <div className="bg-slate-900/50 border border-slate-700 rounded-lg p-2">
          <div className="flex flex-wrap gap-3 text-[11px] text-slate-400 mb-2">
            <span><span className="inline-block w-3 h-3 rounded bg-emerald-600/40 border border-emerald-500/60 align-middle" /> Libre</span>
            <span><span className="inline-block w-3 h-3 rounded bg-amber-400 align-middle" /> En el campo</span>
            <span><span className="inline-block w-3 h-3 rounded bg-slate-800 border border-slate-700 align-middle" /> Ocupada</span>
          </div>
          {!cartas ? <Spinner /> : (
            <div className="grid gap-1 max-h-60 overflow-y-auto pr-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(46px, 1fr))' }}>
              {cartas.filter((c) => !c.regalo).map((c) => {
                const elegida = numeros.includes(c.n);
                return (
                  <button
                    key={c.n}
                    type="button"
                    disabled={!c.libre}
                    onClick={() => alternarCarta(c.n)}
                    className={`h-9 rounded text-xs font-semibold border transition ${elegida ? 'bg-amber-400 border-amber-300 text-slate-900' : c.libre && c.regalo ? 'bg-violet-600/40 border-violet-400/70 text-violet-100 hover:bg-violet-500/50' : c.libre ? 'bg-emerald-600/30 border-emerald-500/60 text-emerald-100 hover:bg-emerald-500/40' : 'bg-slate-800 border-slate-700 text-slate-600 line-through cursor-not-allowed'}`}
                  >{c.n}</button>
                );
              })}
            </div>
          )}
          {/* Regalos: sección aparte con su subtítulo; solo se muestran los ya asignados (no los 100 libres de una vez). */}
          {cartas && sorteo?.regalo_activo && (() => {
            const asignados = cartas.filter((c) => c.regalo && !c.libre);
            return (
              <div className="mt-3 pt-2 border-t border-slate-700/60">
                <div className="text-xs font-bold text-violet-300 mb-1.5">🎁 Cartones de regalo asignados ({asignados.length}{sorteo.regaloTotal != null ? ` de ${sorteo.regaloTotal}` : ''})</div>
                {asignados.length ? (
                  <div className="flex flex-wrap gap-1">
                    {asignados.map((c) => (
                      <span key={c.n} className="h-7 px-2 inline-flex items-center rounded text-xs font-semibold bg-violet-600/40 border border-violet-400/70 text-violet-100">{c.n}</span>
                    ))}
                  </div>
                ) : <p className="text-xs text-slate-500">Todavía no se ha asignado ningún regalo.</p>}
              </div>
            );
          })()}
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// FIGURA EN GRANDE: imagen (PNG) con la forma de la figura, para enviarla al grupo de WhatsApp.
// Se dibuja en un <canvas> (así sale igual al descargarla, copiarla o compartirla).
// ---------------------------------------------------------------------------
async function dibujarFiguraPNG(figura, sorteo) {
  try { await Promise.all([document.fonts.load('900 80px Orbitron'), document.fonts.load('700 40px Rajdhani')]); } catch (e) { /* si no cargan, usa la letra por defecto */ }
  const W = 1080; const H = 1400;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  // fondo
  const fondo = g.createLinearGradient(0, 0, W, H);
  fondo.addColorStop(0, '#0c0824'); fondo.addColorStop(0.55, '#1d1558'); fondo.addColorStop(1, '#14307f');
  g.fillStyle = fondo; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(150,140,255,0.07)'; g.lineWidth = 2;
  for (let x = 0; x <= W; x += 54) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y <= H; y += 54) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  const brillo = g.createRadialGradient(W, 0, 0, W, 0, 700); brillo.addColorStop(0, 'rgba(65,105,225,0.45)'); brillo.addColorStop(1, 'rgba(65,105,225,0)');
  g.fillStyle = brillo; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // marca
  g.fillStyle = '#b9afff'; g.font = '800 44px Orbitron, Rajdhani, sans-serif';
  g.fillText('★  BINGO JY  ★', W / 2, 70);
  // nombre de la figura (se achica si es largo)
  const nombre = String(figura.label || figura.patron).toUpperCase();
  let tam = 96;
  g.font = `900 ${tam}px Orbitron, Rajdhani, sans-serif`;
  while (g.measureText(nombre).width > W - 120 && tam > 40) { tam -= 4; g.font = `900 ${tam}px Orbitron, Rajdhani, sans-serif`; }
  g.shadowColor = '#7c6cff'; g.shadowBlur = 30; g.fillStyle = '#ffffff';
  g.fillText(nombre, W / 2, 235);
  g.shadowBlur = 0;
  g.fillStyle = '#8aa2ff'; g.fillRect(W / 2 - 120, 300, 240, 6);
  // tablero
  const px = 70; const py = 335; const pw = W - 140; const ph = 940;
  rr(px, py, pw, ph, 36); g.fillStyle = 'rgba(8,6,32,0.78)'; g.fill();
  g.lineWidth = 4; g.strokeStyle = '#8b7bff'; g.stroke();
  const gap = 12; const cel = 152; const tw = 5 * cel + 4 * gap; const x0 = px + (pw - tw) / 2;
  const colores = ['#e0262f', '#f97316', '#eab308', '#16a34a', '#2563eb'];
  'BINGO'.split('').forEach((l, i) => {
    const x = x0 + i * (cel + gap);
    rr(x, py + 26, cel, 78, 16); g.fillStyle = colores[i]; g.fill();
    g.fillStyle = '#fff'; g.font = '900 54px Orbitron, Rajdhani, sans-serif'; g.fillText(l, x + cel / 2, py + 66);
  });
  const mask = figura.preview || [];
  for (let r = 0; r < 5; r++) {
    for (let k = 0; k < 5; k++) {
      const x = x0 + k * (cel + gap); const y = py + 26 + 78 + 16 + r * (cel + gap);
      const on = !!(mask[r] && mask[r][k]);
      const centro = r === 2 && k === 2;
      rr(x, y, cel, cel, 26);
      if (on) {
        const gr = g.createLinearGradient(x, y, x + cel, y + cel); gr.addColorStop(0, '#9b7bff'); gr.addColorStop(1, '#3b63f0');
        g.shadowColor = '#7c6cff'; g.shadowBlur = 26; g.fillStyle = gr; g.fill(); g.shadowBlur = 0;
        g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.stroke();
        g.fillStyle = '#fff'; g.font = '900 ' + (centro ? 74 : 92) + 'px Rajdhani, sans-serif';
        g.fillText(centro ? '★' : '✔', x + cel / 2, y + cel / 2 + 4);
      } else {
        g.fillStyle = 'rgba(120,110,200,0.14)'; g.fill();
        g.lineWidth = 2; g.strokeStyle = 'rgba(150,140,255,0.28)'; g.stroke();
        if (centro) { g.fillStyle = 'rgba(185,175,255,0.55)'; g.font = '900 30px Orbitron, sans-serif'; g.fillText('LIBRE', x + cel / 2, y + cel / 2); }
      }
    }
  }
  // premio
  if (Number(figura.premio) > 0) {
    g.fillStyle = '#fcd34d'; g.font = '900 52px Orbitron, Rajdhani, sans-serif';
    g.fillText('🏆 Premio: Bs ' + Number(figura.premio).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), W / 2, 1330);
  } else {
    g.fillStyle = '#d6d0ff'; g.font = '700 40px Rajdhani, sans-serif';
    g.fillText('Completa esta figura para cantar BINGO', W / 2, 1330);
  }
  return c;
}

// Todas las figuras del sorteo juntas en UNA sola imagen (para mandarla de una vez al grupo).
async function dibujarTodasFigurasPNG(figuras, sorteo) {
  try { await Promise.all([document.fonts.load('900 40px Orbitron'), document.fonts.load('700 30px Rajdhani')]); } catch (e) { /* letra por defecto */ }
  const W = 1080; const margen = 50; const sep = 30; const pad = 18; const g6 = 7;
  const n = figuras.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
  const filas = Math.ceil(n / cols);
  const tw = Math.floor((W - 2 * margen - (cols - 1) * sep) / cols);
  const cel = Math.floor((tw - 2 * pad - 4 * g6) / 5);
  const hayPremio = figuras.some((x) => Number(x.premio) > 0);
  const labelH = 64; const letrasH = Math.round(cel * 0.48) + 10; const premioH = hayPremio ? 56 : 0;
  const tileH = pad + labelH + letrasH + 5 * cel + 4 * g6 + pad + premioH;
  const cabH = 290; const pieH = 110;
  const H = cabH + filas * (tileH + sep) + pieH;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  const fondo = g.createLinearGradient(0, 0, W, H);
  fondo.addColorStop(0, '#0c0824'); fondo.addColorStop(0.55, '#1d1558'); fondo.addColorStop(1, '#14307f');
  g.fillStyle = fondo; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(150,140,255,0.07)'; g.lineWidth = 2;
  for (let x = 0; x <= W; x += 54) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y <= H; y += 54) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  const brillo = g.createRadialGradient(W, 0, 0, W, 0, 700); brillo.addColorStop(0, 'rgba(65,105,225,0.45)'); brillo.addColorStop(1, 'rgba(65,105,225,0)');
  g.fillStyle = brillo; g.fillRect(0, 0, W, 900);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#b9afff'; g.font = '800 44px Orbitron, Rajdhani, sans-serif';
  g.fillText('★  BINGO JY  ★', W / 2, 66);
  g.shadowColor = '#7c6cff'; g.shadowBlur = 28; g.fillStyle = '#ffffff'; g.font = '900 70px Orbitron, Rajdhani, sans-serif';
  g.fillText('FIGURAS', W / 2, 205);
  g.shadowBlur = 0; g.fillStyle = '#8aa2ff'; g.fillRect(W / 2 - 120, 255, 240, 6);
  const colores = ['#e0262f', '#f97316', '#eab308', '#16a34a', '#2563eb'];
  figuras.forEach((fig, i) => {
    const fila = Math.floor(i / cols); const col = i % cols;
    // la ultima fila, si queda incompleta, se centra
    const enFila = fila === filas - 1 ? n - fila * cols : cols;
    const offset = fila === filas - 1 ? ((cols - enFila) * (tw + sep)) / 2 : 0;
    const x = margen + offset + col * (tw + sep); const y = cabH + fila * (tileH + sep);
    rr(x, y, tw, tileH, 28); g.fillStyle = 'rgba(8,6,32,0.78)'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#8b7bff'; g.stroke();
    const nombre = String(fig.label || fig.patron).toUpperCase();
    let tam = 34; g.font = `800 ${tam}px Orbitron, Rajdhani, sans-serif`;
    while (g.measureText(nombre).width > tw - 28 && tam > 16) { tam -= 2; g.font = `800 ${tam}px Orbitron, Rajdhani, sans-serif`; }
    g.fillStyle = '#ffffff'; g.fillText(nombre, x + tw / 2, y + pad + labelH / 2);
    const bw = 5 * cel + 4 * g6; const bx = x + (tw - bw) / 2; const by = y + pad + labelH;
    'BINGO'.split('').forEach((l, k) => {
      const lx = bx + k * (cel + g6);
      rr(lx, by, cel, letrasH - 10, 10); g.fillStyle = colores[k]; g.fill();
      g.fillStyle = '#fff'; g.font = `900 ${Math.round(cel * 0.34)}px Orbitron, Rajdhani, sans-serif`; g.fillText(l, lx + cel / 2, by + (letrasH - 10) / 2 + 1);
    });
    const mask = fig.preview || [];
    for (let r = 0; r < 5; r++) {
      for (let k = 0; k < 5; k++) {
        const cx = bx + k * (cel + g6); const cy = by + letrasH + r * (cel + g6);
        const on = !!(mask[r] && mask[r][k]); const centro = r === 2 && k === 2;
        rr(cx, cy, cel, cel, Math.round(cel * 0.18));
        if (on) {
          const gr = g.createLinearGradient(cx, cy, cx + cel, cy + cel); gr.addColorStop(0, '#9b7bff'); gr.addColorStop(1, '#3b63f0');
          g.fillStyle = gr; g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.stroke();
          g.fillStyle = '#fff'; g.font = '900 ' + Math.round(cel * 0.6) + 'px Rajdhani, sans-serif'; g.fillText(centro ? '★' : '✔', cx + cel / 2, cy + cel / 2 + 2);
        } else {
          g.fillStyle = 'rgba(120,110,200,0.14)'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(150,140,255,0.28)'; g.stroke();
          if (centro) { g.fillStyle = 'rgba(185,175,255,0.55)'; g.font = '900 ' + Math.round(cel * 0.2) + 'px Orbitron, sans-serif'; g.fillText('LIBRE', cx + cel / 2, cy + cel / 2); }
        }
      }
    }
    if (hayPremio && Number(fig.premio) > 0) {
      g.fillStyle = '#fcd34d'; g.font = '900 32px Orbitron, Rajdhani, sans-serif';
      g.fillText('🏆 Bs ' + Number(fig.premio).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), x + tw / 2, y + tileH - pad - 24);
    }
  });
  g.fillStyle = '#d6d0ff'; g.font = '700 38px Rajdhani, sans-serif';
  g.fillText('Completa una figura para cantar BINGO', W / 2, H - 56);
  return c;
}

function FiguraGrandeModal({ figuras, inicial, sorteo, onClose }) {
  const lista = figuras || [];
  const [idx, setIdx] = useState(Math.max(0, lista.findIndex((x) => x.patron === inicial)));
  const [todas, setTodas] = useState(inicial === '__todas'); // todas las figuras juntas en una sola imagen
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState('');
  const canvasRef = useRef(null);
  const fig = lista[idx];
  useEffect(() => {
    let vivo = true;
    setUrl(''); setMsg('');
    if (!fig) return undefined;
    const dibujo = todas ? dibujarTodasFigurasPNG(lista, sorteo) : dibujarFiguraPNG(fig, sorteo);
    dibujo.then((cv) => { if (!vivo) return; canvasRef.current = cv; setUrl(cv.toDataURL('image/png')); });
    return () => { vivo = false; };
  }, [idx, todas]);
  if (!fig) return null;
  const nombreArchivo = todas ? 'figuras-del-sorteo.png' : 'figura-' + String(fig.label || fig.patron).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.png';
  function aBlob() { return new Promise((res) => canvasRef.current.toBlob(res, 'image/png')); }
  function descargar() {
    const a = document.createElement('a'); a.href = url; a.download = nombreArchivo; a.click();
    setMsg('✅ Imagen descargada. Adjúntala en el grupo de WhatsApp.');
  }
  async function compartir() {
    try {
      const blob = await aBlob();
      const archivo = new File([blob], nombreArchivo, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) { await navigator.share({ files: [archivo], title: fig.label }); return; }
      descargar();
    } catch (e) { if (e && e.name !== 'AbortError') setMsg('No se pudo compartir; usa "Descargar".'); }
  }
  async function copiar() {
    try {
      const blob = await aBlob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setMsg('✅ Imagen copiada. Pégala en el grupo de WhatsApp (Ctrl+V).');
    } catch (e) { setMsg('Este navegador no deja copiar la imagen; usa "Descargar".'); }
  }
  const btn = 'rounded-xl px-4 py-3 text-base font-bold border border-slate-600 bg-slate-800/80 text-slate-100 hover:bg-slate-700 active:scale-[.98] transition';
  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-md max-h-full overflow-y-auto bg-slate-900 border border-bingopurple/40 rounded-2xl p-3 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-violet-100 text-lg">{todas ? '🧩 Todas las figuras' : '🖼️ Figura en grande'}</h3>
          <button type="button" onClick={onClose} className="text-slate-300 text-2xl leading-none px-2" aria-label="Cerrar">×</button>
        </div>
        {lista.length > 1 && (
          <button type="button" className={btn + ' w-full'} onClick={() => setTodas((t) => !t)}>{todas ? '🔍 Ver una por una' : '🧩 Todas en una imagen'}</button>
        )}
        {lista.length > 1 && !todas && (
          <div className="flex items-center justify-between gap-2">
            <button type="button" className={btn} onClick={() => setIdx((idx - 1 + lista.length) % lista.length)}>◀</button>
            <div className="text-sm text-slate-300 text-center">{fig.label} <span className="text-slate-500">({idx + 1}/{lista.length})</span></div>
            <button type="button" className={btn} onClick={() => setIdx((idx + 1) % lista.length)}>▶</button>
          </div>
        )}
        {url ? <img src={url} alt={todas ? 'Todas las figuras' : 'Figura ' + fig.label} className="w-full rounded-xl border border-slate-700" /> : <div className="py-16 text-center text-slate-400">Preparando la imagen…</div>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button type="button" className={btn} disabled={!url} onClick={descargar}>⬇ Descargar</button>
          <button type="button" className={btn} disabled={!url} onClick={copiar}>📋 Copiar</button>
          <button type="button" className={btn + ' !bg-emerald-600/80 !border-emerald-400'} disabled={!url} onClick={compartir}>📤 Compartir</button>
        </div>
        {msg && <div className="text-sm text-emerald-300 text-center">{msg}</div>}
        <p className="text-xs text-slate-500 text-center">Envía esta imagen al grupo para que los jugadores vean {todas ? 'las figuras que se juegan' : 'la figura que se juega'}.</p>
      </div>
    </div>
  );
}

function SorteoDrawPanel({ sorteoId, onClose }) {
  const [sorteo, setSorteo] = useState(null);
  const [patrones, setPatrones] = useState([]);
  const [figuraGrande, setFiguraGrande] = useState(null); // patron de la figura que se ve en grande (imagen para el grupo)
  useEffect(() => { apiFetch('/sorteos/patrones').then((d) => setPatrones(d.patrones)); }, []);
  const [cartones, setCartones] = useState([]);
  const [ganadores, setGanadores] = useState([]);
  // Los avisos de "¡BINGO!" se ocultan solos a los 30s (o antes con la ×) para
  // que no se queden estorbando la pantalla mientras se sigue jugando.
  function ocultarGanador(ganadorId) { setGanadores((prev) => prev.filter((g) => g.ganadorId !== ganadorId)); }
  function programarAutoOcultar(ganadorId) { setTimeout(() => ocultarGanador(ganadorId), 30000); }
  const [enPantallaCompleta, setEnPantallaCompleta] = useState(false); // tablero en pantalla completa: los avisos se dibujan adentro
  const [ocupadoCierre, setOcupadoCierre] = useState(false);
  // Reiniciar el sorteo: ventana propia (no window.prompt/confirm: muchos navegadores de celular y navegadores dentro de otras apps
  // no muestran esos cuadros y el botón parecía no hacer nada).
  const [reiniciarAviso, setReiniciarAviso] = useState(null); // { nNum, nGan, jugado } | null
  const [reiniciarTexto, setReiniciarTexto] = useState('');
  const [reiniciando, setReiniciando] = useState(false);
  const [reiniciarError, setReiniciarError] = useState('');
  function pedirReiniciar() {
    const nNum = (sorteo?.numerosExtraidos || []).length;
    const nGan = (sorteo?.figuras || []).reduce((a, f) => a + ((f.ganadores || []).length), 0);
    setReiniciarTexto('');
    setReiniciarError('');
    setReiniciarAviso({ nNum, nGan, jugado: nNum > 0 || nGan > 0 });
  }
  function confirmarReiniciar() {
    if (!reiniciarAviso) return;
    setReiniciando(true);
    setReiniciarError('');
    // timeout: si el servidor no responde (conexión caída) se avisa en vez de quedarse esperando en silencio.
    socket.timeout(8000).emit('admin:reiniciar-sorteo', { sorteoId, token: localStorage.getItem('bingo_token'), forzar: reiniciarAviso.jugado }, (err, r) => {
      setReiniciando(false);
      if (err) { setReiniciarError('El servidor no respondió. Revisa tu conexión y vuelve a intentarlo.'); return; }
      if (r && r.error) { setReiniciarError(r.error); return; }
      setReiniciarAviso(null);
      loadAll();
    });
  }
  const [conjuntosAbiertos, setConjuntosAbiertos] = useState(new Set());
  // Reclamos/ganadores ya avisados (por socket o por sondeo/reconexión), para
  // no repetir el mismo aviso dos veces. null = todavía no se cargó la
  // primera vez (evita re-avisar de golpe todo lo que ya estaba pendiente al
  // abrir el panel).
  const ganadasVistasRef = useRef(null);

  // La lista de vendidos baja SIN el dibujo de los cartones (pesa muchísimo); el cartón completo solo se pide al abrir esa carta.
  const [detalleGrupos, setDetalleGrupos] = useState({});
  const abiertosRef = useRef(new Set());
  abiertosRef.current = conjuntosAbiertos;
  function cargarDetalleGrupo(grupo) {
    apiFetch(`/cartones?sorteo_id=${sorteoId}&grupo=${grupo}`).then((d) => setDetalleGrupos((prev) => ({ ...prev, [grupo]: d.cartones }))).catch(() => {});
  }
  function toggleConjuntoAbierto(grupo) {
    const abrir = !conjuntosAbiertos.has(grupo);
    setConjuntosAbiertos((prev) => {
      const s = new Set(prev);
      s.has(grupo) ? s.delete(grupo) : s.add(grupo);
      return s;
    });
    if (abrir) cargarDetalleGrupo(grupo);
  }

  const [numerosInput, setNumerosInput] = useState('');
  const [modoAccion, setModoAccion] = useState('numero'); // 'numero' | 'nombre'
  const [nombreAccionInput, setNombreAccionInput] = useState('');
  // Selector de persona (en vez de texto libre): nombres con emojis/apodos/
  // apellidos parecidos hacen que un match de substring sea ambiguo o
  // directamente falle — se busca a medida que se escribe y el admin elige
  // UNA persona de la lista antes de poder verificar/liberar, así la acción
  // siempre cae sobre el jugador exacto (jugador_id), nunca por texto suelto.
  const [resultadosNombre, setResultadosNombre] = useState([]);
  const [jugadorSeleccionado, setJugadorSeleccionado] = useState(null);
  const [accionMsg, setAccionMsg] = useState('');

  // "Apartar cartas": el admin busca entre los jugadores YA registrados (por
  // nombre o WhatsApp) y selecciona; si la persona no está, la registra ahí
  // mismo (nombre + WhatsApp) y queda seleccionada. Después escribe los
  // números de carta y se le apartan (quedan "pendientes" de pago).

  // Edición de figuras (agregar/quitar/cambiar % o monto) y de rango
  // (ampliar o reducir cuántas cartas hay a la venta) de un sorteo ya creado.
  const [editandoFiguras, setEditandoFiguras] = useState(false);
  const [figurasEdit, setFigurasEdit] = useState([]);
  const [nuevaFiguraPatron, setNuevaFiguraPatron] = useState('');
  const [figurasError, setFigurasError] = useState('');
  const [guardandoFiguras, setGuardandoFiguras] = useState(false);
  const [editandoRango, setEditandoRango] = useState(false);
  const [editandoPago, setEditandoPago] = useState(false);
  const [pagoValor, setPagoValor] = useState('');
  const [pagoUnidad, setPagoUnidad] = useState('1440');
  const [rangoHastaEdit, setRangoHastaEdit] = useState('');
  const [rangoError, setRangoError] = useState('');
  const [guardandoRango, setGuardandoRango] = useState(false);
  // Precio del cartón: se puede cambiar en cualquier momento; las compras ya hechas conservan el monto con el que se hicieron.
  const [editandoCosto, setEditandoCosto] = useState(false);
  const [costoEdit, setCostoEdit] = useState('');
  const [costoError, setCostoError] = useState('');
  const [guardandoCosto, setGuardandoCosto] = useState(false);
  async function guardarCosto() {
    const valor = Number(costoEdit);
    if (costoEdit === '' || !Number.isFinite(valor) || valor < 0) { setCostoError('Escribe un precio válido (0 o más).'); return; }
    setCostoError('');
    setGuardandoCosto(true);
    try {
      await apiFetch('/sorteos/' + sorteoId, { method: 'PUT', body: JSON.stringify({ costo: +valor.toFixed(2) }) });
      setEditandoCosto(false);
      loadAll();
    } catch (e) { setCostoError(e.message); }
    finally { setGuardandoCosto(false); }
  }

  function iniciarEdicionFiguras() {
    setFigurasError('');
    setFigurasEdit((sorteo.figuras || []).filter((f) => !f.ganada).map((f) => ({ patron: f.patron, porcentaje: f.porcentaje || 0, monto: f.monto })));
    setNuevaFiguraPatron('');
    setEditandoFiguras(true);
  }
  function agregarFiguraEdit() {
    if (!nuevaFiguraPatron) return;
    setFigurasEdit((prev) => [...prev, { patron: nuevaFiguraPatron, porcentaje: 0, monto: 0 }]);
    setNuevaFiguraPatron('');
  }
  function quitarFiguraEdit(patron) {
    setFigurasEdit((prev) => prev.filter((f) => f.patron !== patron));
  }
  function setFiguraEditValor(patron, campo, valor) {
    setFigurasEdit((prev) => prev.map((f) => (f.patron === patron ? { ...f, [campo]: valor } : f)));
  }
  async function guardarFiguras() {
    setFigurasError('');
    for (const f of figurasEdit) {
      const base = DEPENDENCIAS_FIGURAS[f.patron];
      if (base && !patronesUsadosEdit.has(base)) {
        setFigurasError(`Para jugar "${patrones.find((p) => p.key === f.patron)?.label || f.patron}" primero debes elegir "${patrones.find((p) => p.key === base)?.label || base}".`);
        return;
      }
    }
    setGuardandoFiguras(true);
    try {
      const body = figurasEdit.map((f) => ({
        patron: f.patron,
        porcentaje: sorteo.modo_premio === 'porcentaje' ? Number(f.porcentaje) || 0 : undefined,
        monto: sorteo.modo_premio === 'monto_fijo' || (sorteo.modo_premio === 'sin_premio' && Number(f.monto) > 0) ? Number(f.monto) || 0 : undefined,
      }));
      await apiFetch('/sorteos/' + sorteoId + '/figuras', { method: 'PUT', body: JSON.stringify({ figuras: body }) });
      setEditandoFiguras(false);
      loadAll();
    } catch (e) { setFigurasError(e.message); }
    finally { setGuardandoFiguras(false); }
  }
  const sumaPorcentajeEdit = +figurasEdit.reduce((s, f) => s + (Number(f.porcentaje) || 0), 0).toFixed(2);
  const sumaGanadasPorcentaje = +(sorteo?.figuras || []).filter((f) => f.ganada).reduce((s, f) => s + (f.porcentaje || 0), 0).toFixed(2);
  const sumaTotalEdit = +(sumaPorcentajeEdit + sumaGanadasPorcentaje).toFixed(2);
  const patronesUsadosEdit = new Set([...(sorteo?.figuras || []).filter((f) => f.ganada).map((f) => f.patron), ...figurasEdit.map((f) => f.patron)]);

  function iniciarEdicionRango() {
    setRangoError('');
    setRangoHastaEdit(String(sorteo.rango_hasta));
    setEditandoRango(true);
  }
  async function guardarRango() {
    setRangoError('');
    setGuardandoRango(true);
    try {
      await apiFetch('/sorteos/' + sorteoId + '/rango', { method: 'PUT', body: JSON.stringify({ rango_hasta: Number(rangoHastaEdit) }) });
      setEditandoRango(false);
      loadAll();
    } catch (e) { setRangoError(e.message); }
    finally { setGuardandoRango(false); }
  }

  // Varios avisos seguidos (una venta, una bolilla, una reconexión...) se juntan en UNA sola recarga en vez de pedir todo cada vez.
  const recargaRef = useRef({ timer: null, cartones: false });
  function loadAll() {
    recargaRef.current.cartones = true;
    programarRecarga();
  }
  // Solo el sorteo y los reclamos (lo que cambia con cada bolilla); la lista de vendidos no se vuelve a bajar.
  function loadSorteoSolo() {
    programarRecarga();
  }
  function programarRecarga() {
    if (recargaRef.current.timer) return;
    recargaRef.current.timer = setTimeout(() => {
      const conCartones = recargaRef.current.cartones;
      recargaRef.current = { timer: null, cartones: false };
      cargarSorteo();
      if (conCartones) cargarVendidos();
      else abiertosRef.current.forEach((g) => cargarDetalleGrupo(g)); // una carta abierta sigue mostrando sus números marcados
    }, 350);
  }
  const ultimoVendidosRef = useRef(0);
  function cargarVendidos() {
    ultimoVendidosRef.current = Date.now();
    apiFetch('/cartones?sorteo_id=' + sorteoId + '&ocupados=1&resumen=1').then((d) => setCartones(d.cartones));
    abiertosRef.current.forEach((g) => cargarDetalleGrupo(g));
  }
  function cargarSorteo() {
    apiFetch('/sorteos/' + sorteoId).then((d) => {
      setSorteo(d.sorteo);
      // Respaldo ante desconexiones de WebSocket: si el evento 'bingo-ganador'
      // se perdió, cualquier ganador que aparezca acá y no hayamos registrado
      // todavía se agrega igual al banner. Se rastrea por ganadorId (no por
      // patron) porque una misma figura puede tener varios ganadores
      // legítimos (bingo "corrido") y todos deben avisarse, no solo el primero.
      const nuevos = [];
      (d.sorteo.figuras || []).forEach((f) => {
        (f.ganadores || []).forEach((g) => {
          if (ganadasVistasRef.current?.has(g.ganadorId)) return;
          nuevos.push({
            sorteoId: d.sorteo.id, patron: f.patron, ganadorId: g.ganadorId, usuario: g.jugador, usuarioId: g.jugadorId,
            cartonId: g.cartonId, cartonNumero: g.cartonNumero, grupo: g.grupo,
            letra: g.letra, color: g.color, grid: g.grid, marcados: g.marcados,
            premio: g.premio,
          });
        });
      });
      if (ganadasVistasRef.current === null) {
        ganadasVistasRef.current = new Set((d.sorteo.figuras || []).flatMap((f) => (f.ganadores || []).map((g) => g.ganadorId)));
      } else if (nuevos.length) {
        nuevos.forEach((g) => ganadasVistasRef.current.add(g.ganadorId));
        setGanadores((prev) => {
          const agregados = nuevos.filter((g) => !prev.some((p) => p.ganadorId === g.ganadorId));
          agregados.forEach((g) => programarAutoOcultar(g.ganadorId));
          return [...prev, ...agregados];
        });
      }
    });
  }

  // Cantar/deshacer un número del bombo (tablero 1-75 de abajo) — toggle: si
  // ya estaba cantado, tocarlo de nuevo lo deshace. El estado real vive en el
  // servidor (sorteo.numerosExtraidos); acá solo se dispara el pedido, el
  // socket 'numeros-cantados' (o la respuesta misma) actualiza la vista.
  async function llamarNumero(numero) {
    // Un número que ya salió solo se puede quitar si la admin apagó el candado en Configuración (el servidor lo vuelve a exigir).
    if ((sorteo?.numerosExtraidos || []).includes(numero)) {
      if (sorteo?.bolillasBloqueadas) { setAccionMsg(`El ${numero} ya salió y no se puede quitar. Para poder deshacer números apaga «No permitir deshacer bolillas ya cantadas» en Configuración.`); return; }
      if (!confirm(`¿Quitar el ${numero} de los números cantados?\n\nSe desmarca en los cartones que lo tenían marcado solos y se retiran los bingos que dependían de él.`)) return;
    }
    try {
      const d = await apiFetch(`/sorteos/${sorteoId}/llamar-numero`, { method: 'PUT', body: JSON.stringify({ numero }) });
      setSorteo((prev) => (prev ? { ...prev, numerosExtraidos: d.numerosExtraidos } : prev));
    } catch (e) { setAccionMsg(e.message); }
  }

  // Sorteador automático: saca bolillas solo, a un ritmo aleatorio (configurable en
  // Configuración → Sorteador, no acá). Mientras no esté 'apagado', el tablero manual
  // de arriba queda bloqueado para este sorteo (lo hace cumplir el propio backend).
  const [sorteadorMsg, setSorteadorMsg] = useState('');
  const [ocupadoSorteador, setOcupadoSorteador] = useState(false);
  async function accionSorteador(accion) {
    setOcupadoSorteador(true);
    setSorteadorMsg('');
    try {
      await apiFetch(`/sorteos/${sorteoId}/sorteador-auto/${accion}`, { method: 'POST' });
      loadAll();
    } catch (e) { setSorteadorMsg(e.message); }
    finally { setOcupadoSorteador(false); }
  }

  // "Minimizar" es solo visual (no se guarda, cada admin lo deja como
  // prefiera al entrar). El interruptor de activar/desactivar SÍ se guarda
  // en el sorteo (cantador_activo) porque afecta también lo que ve el
  // jugador en su sala.
  const [cantadorAbierto, setCantadorAbierto] = useState(true);
  const [guardandoCantador, setGuardandoCantador] = useState(false);
  async function toggleCantadorActivo() {
    setGuardandoCantador(true);
    try {
      const nuevoActivo = !sorteo.cantadorActivo;
      await apiFetch(`/sorteos/${sorteoId}/cantador`, { method: 'PUT', body: JSON.stringify({ activo: nuevoActivo }) });
      setSorteo((prev) => (prev ? { ...prev, cantadorActivo: nuevoActivo } : prev));
    } catch (e) { setAccionMsg(e.message); }
    finally { setGuardandoCantador(false); }
  }

  // Check "solo marcar lo que anuncio" (viene marcado por defecto en cada sorteo).
  const [guardandoSolo, setGuardandoSolo] = useState(false);
  const [verNumeros, setVerNumeros] = useState(false);
  async function toggleSoloCantados() {
    setGuardandoSolo(true);
    try {
      const nuevo = !sorteo.soloCantados;
      await apiFetch(`/sorteos/${sorteoId}/solo-cantados`, { method: 'PUT', body: JSON.stringify({ activo: nuevo }) });
      setSorteo((prev) => (prev ? { ...prev, soloCantados: nuevo } : prev));
    } catch (e) { setAccionMsg(e.message); }
    finally { setGuardandoSolo(false); }
  }

  // Independiente del cantador de arriba a propósito -- el admin puede querer
  // que el bot anuncie por voz aunque tenga el tablero visual apagado (ver
  // agregarNumeroCantado en el backend).
  const [guardandoVoz, setGuardandoVoz] = useState(false);
  async function toggleVozAnunciante() {
    setGuardandoVoz(true);
    try {
      const nuevoActivo = !sorteo.vozAnuncianteActiva;
      await apiFetch(`/sorteos/${sorteoId}/voz-anunciante`, { method: 'PUT', body: JSON.stringify({ activo: nuevoActivo }) });
      setSorteo((prev) => (prev ? { ...prev, vozAnuncianteActiva: nuevoActivo } : prev));
    } catch (e) { setAccionMsg(e.message); }
    finally { setGuardandoVoz(false); }
  }

  // Activa este sorteo en la Sala de Juego de los jugadores (solo uno a la vez): sus cartas son las que se juegan.
  async function activarEnSala() {
    try {
      await apiFetch(`/sorteos/${sorteoId}/sala-activa`, { method: 'PUT' });
      loadAll();
    } catch (e) { setAccionMsg(e.message); }
  }
  function abrirEdicionPago() {
    const m = Number(sorteo.minutos_pago) || 0;
    const unidad = m && m % 1440 === 0 ? '1440' : m && m % 60 === 0 ? '60' : '1';
    setPagoUnidad(m ? unidad : '1440');
    setPagoValor(m ? String(m / Number(unidad)) : '');
    setEditandoPago(true);
  }
  async function guardarTiempoPago(usarGeneral) {
    try {
      const n = usarGeneral || pagoValor === '' ? null : Math.round(Number(pagoValor) * Number(pagoUnidad));
      if (n !== null && (!Number.isFinite(n) || n < 1)) { setAccionMsg('Escribe un tiempo válido.'); return; }
      await apiFetch('/sorteos/' + sorteoId, { method: 'PUT', body: JSON.stringify({ minutos_pago: n }) });
      setEditandoPago(false);
      loadAll();
    } catch (e) { setAccionMsg(e.message); }
  }

  useEffect(() => {
    ganadasVistasRef.current = null;
    window.__panelSorteoAbierto = sorteoId;
    loadAll();
    socket.emit('join-sorteo', { sorteoId });
    const onGanador = (p) => {
      if (p.sorteoId != sorteoId) return;
      if (ganadasVistasRef.current?.has(p.ganadorId)) return loadAll();
      ganadasVistasRef.current?.add(p.ganadorId);
      setGanadores((g) => [...g, p]);
      programarAutoOcultar(p.ganadorId);
      loadAll();
    };
    const onReset = (p) => { if (p.sorteoId == sorteoId) { setGanadores([]); ganadasVistasRef.current = new Set(); loadAll(); } };
    const onOtro = (p) => { if (p.sorteoId == sorteoId) loadAll(); };
    const onCompra = (p) => {
      if (p.sorteoId != sorteoId) return;
      setAccionMsg(`🎟️ Cartas asignadas a ${p.jugador} (${money(p.monto)})`);
      loadAll();
    };
    socket.on('bingo-ganador', onGanador);
    socket.on('admin-sync', onOtro);
    const onRevertido = (p) => { if (p.sorteoId == sorteoId) { setGanadores((prev) => prev.filter((x) => x.ganadorId !== p.ganadorId)); ganadasVistasRef.current?.delete(p.ganadorId); loadAll(); } };
    socket.on('ganador-revertido', onRevertido);
    socket.on('sorteo-reiniciado', onReset);
    socket.on('sorteo-iniciado', onOtro);
    socket.on('sorteo-finalizado', onOtro);
    socket.on('cartones-vendidos', onCompra);
    // Cada bolilla marca cartones y avisa 'cartones-actualizados': solo cambian las marcas, no quién tiene qué carta. Por eso la lista de
    // vendidos (lo más pesado) se vuelve a bajar como mucho cada 15 s; entre tanto solo se refresca el sorteo y las cartas abiertas.
    const onCartonesAct = (p) => {
      if (p.sorteoId != sorteoId) return;
      if (Date.now() - ultimoVendidosRef.current > 15000) loadAll(); else loadSorteoSolo();
    };
    socket.on('cartones-actualizados', onCartonesAct);
    const onNumeros = (p) => { if (p.sorteoId == sorteoId) loadSorteoSolo(); };
    socket.on('numeros-cantados', onNumeros);
    // Pausa sola (reclamo) o cambio de estado desde otro dispositivo/pestaña del admin.
    socket.on('sorteador-auto-estado', onOtro);
    // Respaldo ante desconexiones de WebSocket (celular con pantalla
    // bloqueada, cambio de red, app en segundo plano): al reconectar, y
    // también por sondeo periódico como red de seguridad, se refresca todo
    // desde el servidor — así ningún reclamo ni ganador se queda "colgado"
    // solo porque el evento en vivo no llegó a este dispositivo.
    socket.on('connect', loadAll);
    // Tercera red de seguridad: cuando el celular vuelve a primer plano (se
    // desbloquea la pantalla, se vuelve a esta pestaña), los temporizadores
    // en segundo plano pudieron haberse pausado aunque el socket siguiera
    // "conectado" — refresca todo apenas la página vuelve a ser visible.
    const onVisible = () => { if (document.visibilityState === 'visible') loadAll(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (window.__panelSorteoAbierto === sorteoId) window.__panelSorteoAbierto = null;
      socket.emit('leave-sorteo', { sorteoId });
      socket.off('bingo-ganador', onGanador);
      socket.off('admin-sync', onOtro);
      socket.off('ganador-revertido', onRevertido);
      socket.off('sorteo-reiniciado', onReset);
      socket.off('sorteo-iniciado', onOtro);
      socket.off('sorteo-finalizado', onOtro);
      socket.off('cartones-vendidos', onCompra);
      socket.off('cartones-actualizados', onCartonesAct);
      socket.off('numeros-cantados', onNumeros);
      socket.off('sorteador-auto-estado', onOtro);
      socket.off('connect', loadAll);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [sorteoId]);

  function parseNumeros() {
    return numerosInput.split(/[\s,]+/).map((n) => parseInt(n, 10)).filter((n) => !Number.isNaN(n));
  }

  // Busca a medida que se escribe (debounce 300ms) — se limpia sola si ya
  // hay una persona elegida (no tiene sentido seguir buscando) o si el texto
  // queda vacío. No usa una ref de "última búsqueda vigente": el cleanup de
  // useEffect (clearTimeout) ya evita que una búsqueda vieja pise el
  // resultado de una más nueva.
  useEffect(() => {
    if (modoAccion !== 'nombre' || jugadorSeleccionado || !nombreAccionInput.trim()) {
      setResultadosNombre([]);
      return;
    }
    const t = setTimeout(() => {
      apiFetch(`/cartones/buscar-jugadores?sorteo_id=${sorteoId}&nombre=${encodeURIComponent(nombreAccionInput.trim())}`)
        .then((d) => setResultadosNombre(d.jugadores))
        .catch(() => setResultadosNombre([]));
    }, 300);
    return () => clearTimeout(t);
  }, [nombreAccionInput, modoAccion, jugadorSeleccionado, sorteoId]);


  // `criterio` es { numeros: [...] } o { jugador_id: N } — según `modoAccion`,
  // para aplicar la acción a cartones puntuales o a todas las cartas de la
  // persona elegida en el selector.
  function criterioAccion() {
    return modoAccion === 'nombre'
      ? (jugadorSeleccionado ? { jugador_id: jugadorSeleccionado.jugadorId } : null)
      : { numeros: parseNumeros() };
  }
  function criterioVacio(criterio) {
    if (!criterio) return true;
    return criterio.jugador_id !== undefined ? false : !criterio.numeros.length;
  }

  async function marcarPagado(criterio) {
    try {
      const d = await apiFetch('/cartones/verificar-pago', { method: 'PUT', body: JSON.stringify({ sorteo_id: sorteoId, ...criterio }) });
      let msg = d.verificados.length ? `✅ Pago confirmado: ${d.verificados.join(', ')}` : '';
      if (d.noApartados.length) msg += ` · ⚠️ No estaban apartados: ${d.noApartados.join(', ')}`;
      if (d.noEncontrados.length) msg += ` · ❌ No existen: ${d.noEncontrados.join(', ')}`;
      setAccionMsg(msg);
      loadAll();
    } catch (e) { setAccionMsg(`❌ ${e.message}`); }
  }

  async function liberarNumeros(criterio) {
    try {
      const d = await liberarCartasApi({ sorteo_id: sorteoId, ...criterio });
      setAccionMsg(d.liberados.length ? `♻️ Liberados: ${d.liberados.join(', ')}` : 'No se encontraron esos cartones.');
      loadAll();
    } catch (e) { setAccionMsg(`❌ ${e.message}`); }
  }

  async function confirmarPago() {
    const criterio = criterioAccion();
    if (criterioVacio(criterio)) return;
    await marcarPagado(criterio);
    setNumerosInput('');
    setNombreAccionInput('');
    setJugadorSeleccionado(null);
  }

  async function ponerDisponible() {
    const criterio = criterioAccion();
    if (criterioVacio(criterio)) return;
    await liberarNumeros(criterio);
    setNumerosInput('');
    setNombreAccionInput('');
    setJugadorSeleccionado(null);
  }

  async function liberarPendientes() {
    if (!confirm('¿Liberar todos los cartones apartados que aún no han confirmado el pago?')) return;
    const d = await apiFetch(`/sorteos/${sorteoId}/liberar-pendientes`, { method: 'PUT' });
    setAccionMsg(`🧹 Se liberaron ${d.liberados} cartón(es) pendientes de pago.`);
    loadAll();
  }

  // El admin validó a quien no era: quita al ganador, anula su reclamo y deja
  // la figura otra vez en juego. Si el premio ya estaba marcado como pagado el
  // servidor pide confirmación aparte (no se descuenta solo).
  async function revertirGanador(g, label) {
    if (!confirm(`¿Revertir a ${g.jugador || 'este ganador'} en "${label}"?\n\nSe le quita el premio, su bingo queda anulado y la figura vuelve a estar en juego.`)) return;
    const url = `/ventas/ganadores/${g.ganadorId}/revertir`;
    try {
      await apiFetch(url, { method: 'PUT', body: JSON.stringify({}) });
    } catch (e) {
      if (!/pagado/.test(e.message)) { setAccionMsg(`❌ ${e.message}`); return; }
      if (!confirm(`${e.message}\n\n¿Revertir de todas formas?`)) return;
      try { await apiFetch(url, { method: 'PUT', body: JSON.stringify({ confirmarPagado: true }) }); }
      catch (e2) { setAccionMsg(`❌ ${e2.message}`); return; }
    }
    setGanadores((prev) => prev.filter((x) => x.ganadorId !== g.ganadorId));
    setAccionMsg(`↩️ Ganador revertido: ${g.jugador || 'N/A'} — "${label}" vuelve a estar en juego.`);
    loadAll();
  }

  async function eliminarFigura(f) {
    if (!confirm(`¿Sacar "${f.label}" del juego? Ya no se podrá ganar en este sorteo.`)) return;
    await apiFetch(`/sorteos/${sorteoId}/figuras/${f.patron}`, { method: 'DELETE' });
    loadAll();
  }

  // Varios jugadores pueden pegar bingo legítimamente en la misma figura
  // (bingo "corrido"): la figura sigue "en juego" aunque ya tenga uno o más
  // ganadores validados, hasta que el admin decide que ya juntó a todos y la
  // cierra a mano. Cerrarla no borra el historial de ganadores.
  async function cerrarFigura(f) {
    if (!confirm(`¿Cerrar "${f.label}"? Ya no se podrán validar más bingos de esta figura.`)) return;
    await apiFetch(`/sorteos/${sorteoId}/figuras/${f.patron}/cerrar`, { method: 'PUT' });
    loadAll();
  }

  // Aviso "¿cerrar esta figura?": el servidor marca `porCerrar` cuando la figura ya tiene ganador(es), no quedan
  // reclamos pendientes de ella y no se dijo "esperar" -- así sale igual en todas las sesiones del admin.
  async function cerrarFiguraYa(f) {
    setOcupadoCierre(true);
    try { await apiFetch(`/sorteos/${sorteoId}/figuras/${f.patron}/cerrar`, { method: 'PUT' }); } catch (e) { setAccionMsg(e.message); }
    setOcupadoCierre(false);
    loadAll();
  }
  async function posponerCierre(f) {
    setOcupadoCierre(true);
    try { await apiFetch(`/sorteos/${sorteoId}/figuras/${f.patron}/posponer-cierre`, { method: 'PUT' }); } catch (e) { setAccionMsg(e.message); }
    setOcupadoCierre(false);
    loadAll();
  }
  async function alternarBloqueoPanel() {
    const bloquear = !sorteo.panelBloqueado;
    if (!bloquear && !confirm('¿Desbloquear el panel? Volverás a poder marcar números a mano (y a equivocarte con un toque).')) return;
    try { await apiFetch(`/sorteos/${sorteoId}/panel-bloqueado`, { method: 'PUT', body: JSON.stringify({ bloqueado: bloquear }) }); } catch (e) { setAccionMsg(e.message); }
    loadAll();
  }

  const cartonesPorGrupo = new Map();
  cartones.forEach((c) => {
    if (!cartonesPorGrupo.has(c.grupo)) cartonesPorGrupo.set(c.grupo, []);
    cartonesPorGrupo.get(c.grupo).push(c);
  });
  if (!sorteo) return <Spinner />;

  const figuraPorCerrar = (sorteo.figuras || []).find((f) => f.porCerrar) || null;
  const overlayAdmin = (
    <>
      {figuraPorCerrar && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <div className="pop-in w-full max-w-md bg-slate-900 border-4 border-amber-400 rounded-3xl shadow-glow p-6 text-center space-y-4">
            <div className="text-5xl">🏁</div>
            <h3 className="text-2xl font-black text-amber-300 leading-tight">¿Cerrar la figura "{figuraPorCerrar.label}"?</h3>
            <p className="text-sm text-slate-300">
              Ya no quedan reclamos pendientes de esta figura.{' '}
              {(figuraPorCerrar.ganadores || []).length === 1 ? 'Hay 1 ganador validado' : `Hay ${(figuraPorCerrar.ganadores || []).length} ganadores validados`}
              {(figuraPorCerrar.ganadores || []).length > 0 && <>: <strong className="text-violet-200">{figuraPorCerrar.ganadores.map((g) => (g.grupo ? `Carta ${g.grupo}${g.letra ? '·' + g.letra : ''}` : `#${g.cartonNumero}`) + (g.jugador ? ` (${g.jugador})` : '')).join(', ')}</strong></>}.
            </p>
            <p className="text-xs text-slate-400">Si la cerrás, ya no se aceptan más bingos de esta figura y pasa la siguiente. Si todavía pueden cantar otros jugadores, esperá.</p>
            <div className="space-y-2">
              <Button variant="success" className="w-full !py-3 !text-base" disabled={ocupadoCierre} onClick={() => cerrarFiguraYa(figuraPorCerrar)}>✅ Sí, cerrar la figura</Button>
              <Button variant="ghost" className="w-full" disabled={ocupadoCierre} onClick={() => posponerCierre(figuraPorCerrar)}>⏳ No, esperar más bingos</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="space-y-5">
      {!enPantallaCompleta && overlayAdmin}
      {reiniciarAviso && (
        <Modal title="⟲ Reiniciar el sorteo" onClose={() => !reiniciando && setReiniciarAviso(null)}>
          <div className="space-y-3 text-sm text-slate-300">
            {reiniciarAviso.jugado ? (
              <>
                <p>Este sorteo ya se jugó: tiene <b className="text-slate-100">{reiniciarAviso.nNum}</b> número(s) cantado(s){reiniciarAviso.nGan ? <> y <b className="text-slate-100">{reiniciarAviso.nGan}</b> ganador(es)</> : null}.</p>
                <p className="text-amber-300">Reiniciarlo <b>borra</b> los números, las marcas de los cartones, y los ganadores, y no se puede deshacer.</p>
                <div>
                  <Label>Escribe REINICIAR para confirmar</Label>
                  <Input value={reiniciarTexto} onChange={(e) => setReiniciarTexto(e.target.value)} placeholder="REINICIAR" autoComplete="off" />
                </div>
              </>
            ) : (
              <p>Se borrarán las marcas de los cartones y los ganadores.</p>
            )}
            {reiniciarError && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{reiniciarError}</div>}
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" disabled={reiniciando} onClick={() => setReiniciarAviso(null)}>Cancelar</Button>
              <Button variant="danger" disabled={reiniciando || (reiniciarAviso.jugado && reiniciarTexto.trim().toUpperCase() !== 'REINICIAR')} onClick={confirmarReiniciar}>{reiniciando ? 'Reiniciando...' : 'Reiniciar'}</Button>
            </div>
          </div>
        </Modal>
      )}
      <div className="flex items-center justify-between">
        <Button variant="ghost" onClick={onClose}>&larr; Volver a Sorteos</Button>
      </div>

      <Card>
        <div className="flex flex-wrap gap-6 justify-between items-center">
          <div><div className="text-xs text-slate-400">Sorteo</div><div className="font-bold">{sorteo.nombre ? `${sorteo.nombre} · ` : ''}#{sorteo.id} · {sorteo.color}</div></div>
          <div><div className="text-xs text-slate-400">Fecha</div><div className="font-bold">{sorteo.fecha_hora?.replace('T', ' ')}</div></div>
          <div>
            <div className="text-xs text-slate-400">Costo</div>
            {editandoCosto ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="number" step="0.01" min="0" autoFocus value={costoEdit}
                  onChange={(e) => setCostoEdit(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') guardarCosto(); if (e.key === 'Escape') setEditandoCosto(false); }}
                  className="w-24 bg-slate-800/70 border border-slate-700 focus:border-bingoaccent focus:outline-none rounded-lg px-2 py-1 text-sm text-slate-100"
                />
                <button type="button" onClick={guardarCosto} disabled={guardandoCosto} title="Guardar el precio" className="text-emerald-400 hover:text-emerald-300 font-bold disabled:opacity-40">✔</button>
                <button type="button" onClick={() => { setEditandoCosto(false); setCostoError(''); }} title="Cancelar" className="text-slate-400 hover:text-white">✖</button>
              </div>
            ) : (
              <div className="font-bold flex items-center gap-1.5">
                {money(sorteo.costo)}
                <button type="button" onClick={() => { setCostoEdit(String(sorteo.costo)); setCostoError(''); setEditandoCosto(true); }} title="Cambiar el precio del cartón" className="text-slate-400 hover:text-violet-300 text-xs">✏️</button>
              </div>
            )}
            {costoError && <div className="text-xs text-red-300 mt-1">{costoError}</div>}
            {editandoCosto && <div className="text-[11px] text-slate-500 mt-1 max-w-[190px]">Las compras ya hechas conservan su monto; las nuevas usan este precio.</div>}
          </div>
          <div><div className="text-xs text-slate-400">Vendidos</div><div className="font-bold">{sorteo.vendidos}/{sorteo.totalCartones} <span className="text-emerald-400">({sorteo.pagados} pagados)</span></div></div>
          <div>
            <div className="text-xs text-slate-400">Cartas a la venta</div>
            <div className="font-bold flex items-center gap-1.5">
              {sorteo.rango_desde}-{sorteo.rango_hasta}
              <button type="button" onClick={iniciarEdicionRango} title="Ampliar o reducir la cantidad de cartas" className="text-slate-400 hover:text-violet-300 text-xs">✏️</button>
            </div>
          </div>
          <div><div className="text-xs text-slate-400">Tu Ganancia</div><div className="font-bold text-emerald-400">{money(sorteo.gananciaActual)}</div></div>
          <div><div className="text-xs text-slate-400">Premio Acumulado</div><div className="font-bold text-violet-300">{money(sorteo.premioAcumulado)}</div></div>
          <div><div className="text-xs text-slate-400">Estatus</div><Badge tone={sorteo.estatus === 'en_juego' ? 'yellow' : sorteo.estatus === 'pausado' ? 'red' : sorteo.estatus === 'finalizado' ? 'gray' : 'green'}>{sorteo.estatus}</Badge></div>
          <div>
            <div className="text-xs text-slate-400">Sala de juego</div>
            <div className="font-bold flex items-center gap-1.5 flex-wrap">
              <Badge tone={sorteo.sala_activa ? 'green' : 'gray'}>{sorteo.sala_activa ? '🎮 Activa' : '⏸️ No activa'}</Badge>
              {!sorteo.sala_activa && sorteo.estatus !== 'finalizado' && (
                <button type="button" onClick={activarEnSala} title="Los jugadores verán y jugarán las cartas de este sorteo en su Sala de Juego (se desactiva la de los demás sorteos)" className="text-violet-300 hover:text-violet-200 text-xs underline">Activar para jugar</button>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Tiempo para pagar</div>
            <div className="font-bold flex items-center gap-1.5">
              {sorteo.minutos_pago ? textoMinutosPago(sorteo.minutos_pago) : 'General'}
              <button type="button" onClick={abrirEdicionPago} title="Tiempo que tiene el jugador para pagar al apartar cartas de ESTE sorteo" className="text-slate-400 hover:text-violet-300 text-xs">✏️</button>
            </div>
          </div>
        </div>
        {editandoPago && (
          <div className="mt-3 pt-3 border-t border-slate-700/50 flex flex-wrap items-end gap-2">
            <div>
              <Label>Tiempo para pagar en este sorteo</Label>
              <div className="flex gap-2">
                <Input type="number" min="1" className="w-24" value={pagoValor} onChange={(e) => setPagoValor(e.target.value)} placeholder="Ej: 30" />
                <Select value={pagoUnidad} onChange={(e) => setPagoUnidad(e.target.value)}>
                  <option value="1">minutos</option>
                  <option value="60">horas</option>
                  <option value="1440">días</option>
                </Select>
              </div>
            </div>
            <Button onClick={() => guardarTiempoPago(false)}>Guardar</Button>
            <Button variant="ghost" onClick={() => guardarTiempoPago(true)}>Usar el general</Button>
            <Button variant="ghost" onClick={() => setEditandoPago(false)}>Cancelar</Button>
            <p className="w-full text-xs text-slate-400">Vacío = el tiempo general de Configuración. Hasta 90 días. Se aplica a las compras que se hagan desde ahora en este sorteo.</p>
          </div>
        )}
        {editandoRango && (
          <div className="mt-3 pt-3 border-t border-slate-700/50 flex flex-wrap items-end gap-2">
            <div>
              <Label>Nueva última carta (hoy: {sorteo.rango_desde}-{sorteo.rango_hasta})</Label>
              <Input type="number" min={sorteo.rango_desde} value={rangoHastaEdit} onChange={(e) => setRangoHastaEdit(e.target.value)} className="w-32" />
            </div>
            <Button disabled={guardandoRango} onClick={guardarRango}>{guardandoRango ? 'Guardando...' : 'Guardar'}</Button>
            <Button variant="ghost" onClick={() => setEditandoRango(false)}>Cancelar</Button>
            {rangoError && <div className="w-full text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{rangoError}</div>}
            <p className="w-full text-xs text-slate-500">
              Un número más alto agrega cartas nuevas a la venta. Uno más bajo las quita — solo funciona si esas cartas todavía están disponibles (no apartadas ni vendidas).
            </p>
          </div>
        )}
      </Card>

      {ganadores.length > 0 && (
        <div className="space-y-2">
          {ganadores.map((g, i) => (
            <Card key={i} className="border-emerald-500/60 bg-emerald-500/10 text-center relative">
              <button onClick={() => ocultarGanador(g.ganadorId)} className="absolute top-2 right-2 text-emerald-300/70 hover:text-emerald-100 text-lg leading-none" title="Ocultar aviso">&times;</button>
              <div className="text-2xl font-black text-emerald-300">🎉 ¡BINGO! 🎉</div>
              <div className="text-slate-200 mt-1">
                Figura <b>{sorteo.figuras.find((f) => f.patron === g.patron)?.label || g.patron}</b> — Ganador: <b>{g.usuario}</b>{g.jugadoPorNombre && <span className="text-amber-300"> (JUGADO POR {g.jugadoPorNombre})</span>} — Cartón #{g.cartonNumero} — Premio {money(g.premio)}
              </div>
              {g.grid && (
                <div className="max-w-[320px] mx-auto mt-2">
                  <MiniCard carton={{ grid: g.grid, marcados: g.marcados, color: g.color, numero: g.cartonNumero }} letra={g.grupo ? g.letra : undefined} numerosGanadores={g.numerosGanadores} legible />
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-bold text-violet-100">Control del Juego</h3>
          <div className="flex flex-wrap items-center gap-2">
            {sorteo.estatus === 'activo' && (
              <Button
                variant="success"
                onClick={() => socket.emit('admin:iniciar-sorteo', { sorteoId, token: localStorage.getItem('bingo_token') }, (r) => { if (r?.error) setAccionMsg(`❌ ${r.error}`); })}
              >▶ Iniciar Juego</Button>
            )}
            {sorteo.estatus === 'en_juego' && <Badge tone="yellow">En juego</Badge>}
            {sorteo.estatus === 'finalizado' && <Badge tone="gray">Finalizado</Badge>}
            {/* Seguridad: un sorteo ya jugado solo se reinicia escribiendo REINICIAR (ventana propia, ver pedirReiniciar). */}
            <Button variant="danger" onClick={pedirReiniciar}>⟲ Reiniciar</Button>
          </div>
        </div>
        <p className="text-xs text-slate-400 mt-2">"Iniciar Juego" arranca el sorteo.</p>
      </Card>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-violet-100">🎙️ Números Cantados</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleCantadorActivo}
              disabled={guardandoCantador}
              title="Activar o desactivar el cantador para este sorteo"
              className={`text-xs px-2.5 py-1 rounded-full border transition disabled:opacity-50 ${sorteo.cantadorActivo ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300' : 'bg-slate-800/60 border-slate-700 text-slate-400'}`}
            >
              {sorteo.cantadorActivo ? '✅ Activado' : '⭘ Desactivado'}
            </button>
            <button
              type="button"
              onClick={toggleVozAnunciante}
              disabled={guardandoVoz}
              title="Anuncia por voz cada número cantado en la sala del jugador -- funciona aunque el cantador de arriba esté desactivado"
              className={`text-xs px-2.5 py-1 rounded-full border transition disabled:opacity-50 ${sorteo.vozAnuncianteActiva ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300' : 'bg-slate-800/60 border-slate-700 text-slate-400'}`}
            >
              {sorteo.vozAnuncianteActiva ? '🔊 Voz activada' : '🔇 Voz desactivada'}
            </button>
            {sorteo.cantadorActivo && (
              <button type="button" onClick={() => setCantadorAbierto((v) => !v)} className="text-xs text-slate-400 hover:text-slate-200 transition">
                {cantadorAbierto ? '▲ Minimizar' : '▼ Mostrar tablero'}
              </button>
            )}
          </div>
        </div>
        {!sorteo.cantadorActivo ? (
          <p className="text-xs text-slate-500">Desactivado para este sorteo — ni vos ni los jugadores van a ver el cantador (por ejemplo, si vas a usar un sorteador físico aparte). Tocá "Activado" arriba si lo querés usar.</p>
        ) : (
          <>
            <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input type="checkbox" checked={!!sorteo.soloCantados} disabled={guardandoSolo} onChange={toggleSoloCantados} className="mt-0.5 accent-bingoaccent" />
              <span>Permitir que los usuarios solo marquen los números que yo anuncio <span className="text-slate-500">(mientras cantas por el panel o el bot, no pueden marcar números que aún no salieron)</span></span>
            </label>
            <LlamadorBolas numerosExtraidos={sorteo.numerosExtraidos || []} />
            <div className="flex justify-center">
              <button type="button" onClick={() => setVerNumeros(true)} className="text-xs px-3 py-1.5 rounded-lg border border-slate-600 bg-slate-800/60 text-slate-200 hover:text-white hover:border-slate-500 transition">📜 Ver números en orden de salida</button>
            </div>
            {verNumeros && <NumerosEnOrdenModal numerosExtraidos={sorteo.numerosExtraidos || []} onClose={() => setVerNumeros(false)} />}
            {cantadorAbierto && (
              sorteo.estatus === 'en_juego' ? (
                <>
                  <div className="bg-slate-800/40 border border-slate-700 rounded-xl p-3 space-y-2">
                    <h4 className="text-sm font-bold text-violet-200 flex items-center gap-2">
                      🎲 Sorteador Automático
                      <Badge tone={sorteo.sorteadorAutoEstado === 'corriendo' ? 'green' : sorteo.sorteadorAutoEstado === 'pausado' ? 'yellow' : 'gray'}>
                        {sorteo.sorteadorAutoEstado === 'corriendo' ? 'Corriendo' : sorteo.sorteadorAutoEstado === 'pausado' ? 'Pausado' : 'Apagado'}
                      </Badge>
                    </h4>
                    <p className="text-[11px] text-slate-500">El ritmo (segundos entre bolillas) se configura en Configuración → Sorteador — vale para todos los sorteos.</p>
                    {sorteadorMsg && <div className="text-xs text-amber-300">{sorteadorMsg}</div>}
                    <div className="flex flex-wrap gap-2">
                      {sorteo.sorteadorAutoEstado === 'apagado' && (
                        <Button variant="success" disabled={ocupadoSorteador} onClick={() => accionSorteador('iniciar')}>▶ Iniciar sorteador automático</Button>
                      )}
                      {sorteo.sorteadorAutoEstado === 'corriendo' && (
                        <Button variant="ghost" disabled={ocupadoSorteador} onClick={() => accionSorteador('pausar')}>⏸ Pausar</Button>
                      )}
                      {sorteo.sorteadorAutoEstado === 'pausado' && (
                        <Button variant="success" disabled={ocupadoSorteador} onClick={() => accionSorteador('reanudar')}>▶ Reanudar</Button>
                      )}
                      {sorteo.sorteadorAutoEstado !== 'apagado' && (
                        <Button variant="danger" disabled={ocupadoSorteador} onClick={() => { if (confirm('¿Detener el sorteador automático? Vas a volver a cantar manualmente.')) accionSorteador('detener'); }}>⏹ Detener</Button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-700/60">
                      {sorteo.panelBloqueadoPorBot ? (
                        <span className="text-[11px] text-amber-300 flex-1 min-w-[180px]">🔒 Panel bloqueado: el bot de WhatsApp está en modo «Publicar en el grupo». Solo canta el sorteador automático. Para cantar a mano, cambia el bot a «Leer del grupo» en Configuración.</span>
                      ) : (
                        <>
                          <Button variant={sorteo.panelBloqueado ? 'success' : 'ghost'} onClick={alternarBloqueoPanel}>{sorteo.panelBloqueado ? '🔓 Desbloquear panel' : '🔒 Bloquear panel'}</Button>
                          <span className="text-[11px] text-slate-500 flex-1 min-w-[180px]">Bloqueado, el tablero 1-75 no responde a toques: solo canta el sorteador automático (evita marcar un número por error).</span>
                        </>
                      )}
                    </div>
                  </div>
                  {sorteo.sorteadorAutoEstado === 'apagado' && sorteo.panelBloqueado ? (
                    <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 text-center">
                      {sorteo.panelBloqueadoPorBot ? '🔒 Panel bloqueado mientras el bot esté en «Publicar en el grupo» — no se puede cantar a mano. Inicia el sorteador automático o cambia el bot a «Leer del grupo».' : '🔒 Panel bloqueado — no se puede cantar a mano. Iniciá el sorteador automático o desbloqueá el panel.'}
                    </p>
                  ) : sorteo.sorteadorAutoEstado === 'apagado' ? (
                    <p className="text-xs text-slate-400">Toca un número a medida que lo vayas sacando del bombo — se refleja en vivo en la pantalla de todos los jugadores. {sorteo.bolillasBloqueadas ? 'Un número que ya salió no se puede quitar (puedes permitirlo en Configuración → «No permitir deshacer bolillas ya cantadas»).' : 'Si te equivocas, toca de nuevo el número ya cantado para quitarlo.'}</p>
                  ) : (
                    <p className="text-xs text-sky-300 bg-sky-500/10 border border-sky-500/30 rounded-lg px-3 py-2 text-center">
                      🤖 El sorteador automático está {sorteo.sorteadorAutoEstado === 'corriendo' ? 'corriendo' : 'pausado'} — el tablero de abajo es de solo lectura mientras tanto.
                    </p>
                  )}
                  <TableroCantador
                    numerosExtraidos={sorteo.numerosExtraidos || []}
                    onToggle={sorteo.sorteadorAutoEstado === 'apagado' && !sorteo.panelBloqueado ? llamarNumero : undefined}
                    overlay={overlayAdmin}
                    onPantallaCompleta={setEnPantallaCompleta}
                    bloqueado={!!sorteo.panelBloqueado}
                    onToggleBloqueo={sorteo.panelBloqueadoPorBot ? undefined : alternarBloqueoPanel}
                    figuras={sorteo.figuras}
                    titulo={sorteo.nombre || `Sorteo #${sorteo.id} · ${sorteo.color}`}
                    estado={sorteo.sorteadorAutoEstado}
                    onIniciar={() => accionSorteador('iniciar')}
                    onPausar={() => accionSorteador('pausar')}
                    onReanudar={() => accionSorteador('reanudar')}
                    onDetener={() => { if (confirm('¿Detener el sorteador automático? Vas a volver a cantar manualmente.')) accionSorteador('detener'); }}
                    ocupado={ocupadoSorteador}
                  />
                </>
              ) : (
                <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 text-center">⏳ Iniciá el juego (arriba, "▶ Iniciar Juego") para poder empezar a cantar números.</p>
              )
            )}
          </>
        )}
      </Card>

      {figuraGrande && <FiguraGrandeModal figuras={sorteo.figuras} inicial={figuraGrande} sorteo={sorteo} onClose={() => setFiguraGrande(null)} />}
      <Card className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-violet-100">Figuras del Sorteo</h3>
          {!editandoFiguras && (
            <div className="flex flex-wrap items-center gap-2">
              {(sorteo.figuras || []).length > 1 && <Button variant="ghost" onClick={() => setFiguraGrande('__todas')} title="Todas las figuras juntas en una sola imagen para enviarla al grupo">🧩 Todas en una imagen</Button>}
              <Button variant="ghost" onClick={iniciarEdicionFiguras}>✏️ Editar figuras</Button>
            </div>
          )}
        </div>
        <p className="text-xs text-slate-400">👥 Puede haber varios ganadores por figura: al validar un bingo la figura sigue abierta para validar a quien empató, y la cierras tú con "✅ Cerrar figura". Si hay varios, el premio de la figura se reparte en partes iguales entre ellos.</p>
        {!editandoFiguras ? (
          (sorteo.figuras || []).map((f) => (
            <div key={f.patron} className="flex flex-col gap-1.5 bg-slate-800/40 rounded-lg px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{f.label}</span>
                  <button type="button" onClick={() => setFiguraGrande(f.patron)} title="Ver la figura en grande para enviarla al grupo" className="text-xs px-2 py-0.5 rounded-lg border border-bingopurple/50 text-violet-200 hover:bg-bingopurple/20 transition">🖼️ Ver grande</button>
                  <span className="text-xs text-slate-400">
                    {sorteo.modo_premio === 'sin_premio' ? '(sin monto definido)' : `(${sorteo.modo_premio === 'monto_fijo' ? `monto fijo · ${money(f.premio)}` : `hasta ${money(f.premioMax)}`})`}
                  </span>
                </div>
                {f.cerrada ? (
                  <span className="text-xs text-slate-500 font-semibold shrink-0">🔒 Cerrada</span>
                ) : f.bloqueada ? (
                  <span className="text-xs text-slate-500 font-semibold shrink-0">🔒 Se activa tras {f.activaTrasLabel}</span>
                ) : (
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-amber-400 font-bold">⏳ En juego</span>
                    {f.ganada ? (
                      <button type="button" onClick={() => cerrarFigura(f)} title="Cerrar la figura (ya no se validarán más bingos de esta)" className="text-emerald-300 hover:text-emerald-200 text-xs font-bold">✅ Cerrar figura</button>
                    ) : (
                      <button type="button" onClick={() => eliminarFigura(f)} title="Sacar esta figura del juego" className="text-red-400 hover:text-red-300 text-xs">🗑️</button>
                    )}
                  </div>
                )}
              </div>
              {f.ganada && (
                <div className="space-y-0.5 pl-1 border-l-2 border-emerald-500/40">
                  {f.ganadores.map((g) => (
                    <div key={g.ganadorId} className="text-xs text-emerald-400 font-semibold pl-2 flex items-start justify-between gap-2">
                      <span>✅ {g.jugador || 'N/A'}{g.jugadoPorNombre && <span className="text-amber-300"> (JUGADO POR {g.jugadoPorNombre})</span>} — {g.grupo ? `Carta ${g.grupo}${g.letra ? ` · Cartón ${g.letra}` : ''}` : `Cartón #${g.cartonNumero}`} · {money(g.premio)}</span>
                      <button type="button" onClick={() => revertirGanador(g, f.label)} title="Quitar a este ganador y reactivar la figura (por si el admin se equivocó)" className="shrink-0 text-[11px] font-semibold text-red-400 hover:text-red-300 border border-red-500/40 rounded px-1.5 py-0.5">↩ Revertir</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        ) : (
          <div className="space-y-3">
            {(sorteo.figuras || []).filter((f) => f.ganada).map((f) => (
              <div key={f.patron} className="flex items-center justify-between gap-3 bg-slate-800/20 rounded-lg px-3 py-2 opacity-70">
                <span className="font-semibold text-sm">{f.label}</span>
                <span className="text-xs text-emerald-400 font-semibold">✅ Ya ganada (no se puede editar)</span>
              </div>
            ))}
            {figurasEdit.map((f) => {
              const def = patrones.find((p) => p.key === f.patron);
              return (
                <div key={f.patron} className="flex items-center gap-2 bg-slate-800/40 rounded-lg px-3 py-2">
                  <span className="font-semibold text-sm flex-1">{def?.label || f.patron}</span>
                  {sorteo.modo_premio === 'porcentaje' && (
                    <Input type="number" min="0" max="100" value={f.porcentaje} onChange={(e) => setFiguraEditValor(f.patron, 'porcentaje', Number(e.target.value))} className="w-20" />
                  )}
                  {sorteo.modo_premio === 'porcentaje' && <span className="text-xs text-slate-400">%</span>}
                  {(sorteo.modo_premio === 'monto_fijo' || sorteo.modo_premio === 'sin_premio') && (
                    <>
                      <span className="text-xs text-slate-400">Premio Bs</span>
                      <Input type="number" min="0" value={f.monto ?? ''} placeholder="0"  onChange={(e) => setFiguraEditValor(f.patron, 'monto', Number(e.target.value))} className="w-24" />
                    </>
                  )}
                  <button type="button" onClick={() => quitarFiguraEdit(f.patron)} title="Quitar" className="text-red-400 hover:text-red-300 text-xs">🗑️</button>
                </div>
              );
            })}
            {!figurasEdit.length && <p className="text-xs text-slate-500">No hay figuras en juego. Agrega al menos una.</p>}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Select value={nuevaFiguraPatron} onChange={(e) => setNuevaFiguraPatron(e.target.value)} className="flex-1 min-w-[160px]">
                <option value="">+ Elegir figura para agregar...</option>
                {patrones.filter((p) => !patronesUsadosEdit.has(p.key)).map((p) => (
                  <option key={p.key} value={p.key}>{p.label}</option>
                ))}
              </Select>
              <Button variant="ghost" disabled={!nuevaFiguraPatron} onClick={agregarFiguraEdit}>+ Agregar</Button>
            </div>
            {sorteo.modo_premio === 'porcentaje' && (
              <div className={`text-xs text-right ${sumaTotalEdit === 100 ? 'text-emerald-400' : 'text-red-400'}`}>
                Suma de % (incluidas las ya ganadas): {sumaTotalEdit}{sumaTotalEdit !== 100 && ' (debe sumar 100)'}
              </div>
            )}
            {figurasError && <div className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{figurasError}</div>}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => setEditandoFiguras(false)}>Cancelar</Button>
              <Button
                disabled={guardandoFiguras || (sorteo.modo_premio === 'porcentaje' && sumaTotalEdit !== 100)}
                onClick={guardarFiguras}
              >{guardandoFiguras ? 'Guardando...' : 'Guardar cambios'}</Button>
            </div>
          </div>
        )}
      </Card>

      <AsignarYVerificar sorteo={sorteo} sorteoId={sorteoId} onCambio={loadAll} />

      {sorteo.estatus === 'activo' || sorteo.regalo_activo ? <RegalosSorteo sorteo={sorteo} sorteoId={sorteoId} onCambio={loadAll} /> : null}

      <WhatsappLivePanel sorteoId={sorteoId} />

      <Card>
        <h3 className="font-bold text-violet-100 mb-3">Registro de Cartas Vendidas ({cartonesPorGrupo.size})</h3>
        {(
          <div className="space-y-2 max-h-[32rem] overflow-y-auto pr-1 -mr-1">
            {[...cartonesPorGrupo.entries()].sort((a, b) => a[0] - b[0]).map(([grupo, cards]) => {
              const abierto = conjuntosAbiertos.has(grupo);
              const pagado = cards.every((c) => c.estado === 'pagado');
              // El backend siempre identifica por Carta (grupo) — para venta
              // individual (sin combo), grupo y número físico son el mismo valor.
              const numerosConjunto = [grupo];
              const etiqueta = cards.length > 1 ? `🎫 Carta ${grupo}` : `#${cards[0].numero}`;
              return (
                <div key={grupo} className="bg-slate-800/40 rounded-lg overflow-hidden border border-slate-700/50 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <button onClick={() => toggleConjuntoAbierto(grupo)} className="font-semibold text-violet-100 text-sm hover:opacity-80 transition">
                      {etiqueta}{pagado ? ' ✅' : ''}
                    </button>
                    <div className="flex gap-1.5 shrink-0">
                      {!pagado && (
                        <Button variant="success" className="!px-2 !py-1 !text-xs" onClick={() => marcarPagado({ numeros: numerosConjunto })}>✅ Pagado</Button>
                      )}
                      <Button
                        variant="ghost"
                        className="!px-2 !py-1 !text-xs"
                        onClick={() => { if (confirm(`¿Liberar ${etiqueta}? Quedará disponible para la venta de nuevo.`)) liberarNumeros({ numeros: numerosConjunto }); }}
                      >
                        ↩ Liberar
                      </Button>
                    </div>
                  </div>
                  <button onClick={() => toggleConjuntoAbierto(grupo)} className="w-full text-left text-slate-400 text-xs mt-0.5 hover:text-slate-300 transition">
                    {cards[0].owner_nombre || 'N/A'} · {abierto ? '▲ ocultar' : '▼ ver cartón'}
                  </button>
                  {abierto && (
                    <div className="mt-2 pt-2 border-t border-slate-700/50">
                      {!detalleGrupos[grupo] ? (
                        <span className="text-slate-500 text-xs">Cargando cartón…</span>
                      ) : detalleGrupos[grupo].length > 1 ? (
                        <ComboCard grupo={grupo} color={cards[0].color} cartones={detalleGrupos[grupo]} legible />
                      ) : (
                        <div className="max-w-[320px]"><MiniCard carton={detalleGrupos[grupo][0]} legible /></div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {!cartones.length && <span className="text-slate-500 text-sm">Todavía no hay cartones vendidos para este sorteo.</span>}
          </div>
        )}
      </Card>
    </div>
  );
}

// Configuración + previsualización en vivo de los mensajes de WhatsApp
// (Disponibles/Pendientes/Lista completa) armados por sorteos.js. Vive DENTRO
// del panel de cada sorteo (SorteoDrawPanel), no como sección aparte — junto
// a la config global (headers/emoji), que también se edita acá mismo. La
// lista/burbuja quedan siempre visibles — lo único que se minimiza (arranca
// minimizado) es la tarjeta de Configuración de Textos, que se usa poco y no
// debe ocuparle pantalla al admin mientras usa el resto del panel.
//
// El texto se arma acá mismo, en el cliente (no por round-trip al servidor en
// cada tecla) para que la burbuja cambie al instante mientras se edita,
// incluso antes de guardar — por eso textoTodo/textoLibres/textoDeudas son un
// mirror de lista-texto/disponibles-texto/pendientes-texto en
// backend/routes/sorteos.js: si se edita el formato de una, hay que editar
// la otra para que no se desalineen.
//
// Este repo (BINGOSUERTE) no tiene "cartones de regalo" ni "pronto pago" —
// a diferencia de otros repos hermanos de este mismo sistema (ej. BINGOZ),
// así que acá no hay separación normales/regalo en ningún lado de este panel.
// (Si algún día se agrega "regalo": los cartones de regalo nunca deben
// aparecer en la pestaña Deudas ni contar como pendientes de pago, porque son
// gratis — no generan deuda que cobrar.)
function WhatsappLivePanel({ sorteoId }) {
  const { logoUrl } = useSettings();
  const [configMinimizada, setConfigMinimizada] = useState(true);
  const [datos, setDatos] = useState(null);
  const [config, setConfig] = useState(null);
  const [encabezado, setEncabezado] = useState('');
  const [piePagina, setPiePagina] = useState('');
  // "Usar la información del sorteo": el encabezado lo arma el servidor con los datos del sorteo.
  const [encabezadoAuto, setEncabezadoAuto] = useState(false);
  const [estadoEncabezado, setEstadoEncabezado] = useState(''); // '', 'guardando', 'guardado', 'error'
  const skipNextAutosave = useRef(true);
  const [subTab, setSubTab] = useState('todo');
  const [busqueda, setBusqueda] = useState('');
  const [copiado, setCopiado] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState('');
  const [pagandoGrupo, setPagandoGrupo] = useState(null);

  // Sin join-sorteo/leave-sorteo acá: SorteoDrawPanel (el padre) ya se
  // suscribió a la sala de este sorteo — este widget solo escucha en el mismo
  // socket. La lista/preview están siempre activas mientras el panel del
  // sorteo esté abierto (no dependen de si la config está minimizada).
  useEffect(() => {
    if (!sorteoId) return;
    setDatos(null);
    // Al abrir un sorteo (o cambiar a otro), el próximo cambio de
    // encabezado/piePagina que dispare el efecto de autoguardado va a ser el
    // de la semilla de abajo, no algo que el admin escribió — se descarta.
    skipNextAutosave.current = true;
    apiFetch('/settings/whatsapp-live').then(setConfig);
    // Semilla el encabezado/pie del sorteo una sola vez por apertura (no en
    // cada refresco de los 5s) para no pisar lo que el admin esté escribiendo.
    let primeraCarga = true;
    const cargarDatos = () => apiFetch(`/sorteos/${sorteoId}/whatsapp-live-datos`).then((d) => {
      setDatos(d);
      if (primeraCarga) {
        setEncabezado(d.sorteo.encabezado || '');
        setPiePagina(d.sorteo.pie_pagina || '');
        setEncabezadoAuto(!!d.sorteo.encabezado_auto);
        primeraCarga = false;
      }
    });
    cargarDatos();
    const onCambio = (p) => { if (p.sorteoId == sorteoId) cargarDatos(); };
    const onActualizados = conPausa(onCambio);
    socket.on('cartones-actualizados', onActualizados);
    socket.on('cartones-vendidos', onCambio);
    socket.on('connect', cargarDatos);
    const onVisible = () => { if (document.visibilityState === 'visible') cargarDatos(); };
    document.addEventListener('visibilitychange', onVisible);
    const interval = setInterval(cargarDatos, 15000);
    return () => {
      onActualizados.cancel();
      socket.off('cartones-actualizados', onActualizados);
      socket.off('cartones-vendidos', onCambio);
      socket.off('connect', cargarDatos);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(interval);
    };
  }, [sorteoId]);

  // Autoguarda el encabezado/pie DE ESTE SORTEO apenas el admin deja de
  // escribir (a diferencia de la config de abajo, que es global a los 9
  // sistemas y sí requiere el botón "Guardar" a propósito). Antes, si el
  // admin escribía un encabezado nuevo y cerraba el panel del sorteo sin
  // acordarse de tocar "Guardar" — para revisar otra pestaña, o porque el
  // navegador del celular recargó la página en segundo plano — el texto se
  // perdía en silencio y volvía a aparecer el último que sí había quedado
  // guardado (p. ej. el de horas antes). Ver diagnóstico de "lista vieja"
  // reportado por bingo_la_negra.
  useEffect(() => {
    if (!sorteoId) return;
    if (skipNextAutosave.current) { skipNextAutosave.current = false; return; }
    setEstadoEncabezado('guardando');
    const t = setTimeout(() => {
      apiFetch('/sorteos/' + sorteoId, { method: 'PUT', body: JSON.stringify({ encabezado, pie_pagina: piePagina, encabezado_auto: encabezadoAuto ? 1 : 0 }) })
        .then(() => apiFetch(`/sorteos/${sorteoId}/whatsapp-live-datos`).then(setDatos))
        .then(() => { setEstadoEncabezado('guardado'); setTimeout(() => setEstadoEncabezado((s) => (s === 'guardado' ? '' : s)), 1500); })
        .catch(() => setEstadoEncabezado('error'));
    }, 800);
    return () => clearTimeout(t);
  }, [encabezado, piePagina, encabezadoAuto, sorteoId]);

  function setCampo(key, value) {
    setConfig((c) => ({ ...c, [key]: value }));
  }

  // Encabezado que realmente sale en la Lista Completa: el generado con los
  // datos del sorteo (si la opción está activa) o el texto manual.
  const encabezadoMostrado = encabezadoAuto ? (datos?.sorteo?.encabezado_efectivo || '') : encabezado;

  // Pasa a escribirlo a mano partiendo del texto generado (no se pierde nada).
  function pasarAManual() {
    setEncabezado(datos?.sorteo?.encabezado_efectivo || encabezado);
    setEncabezadoAuto(false);
  }

  async function guardarConfig() {
    setGuardando(true);
    setMsg('');
    try {
      const [actualizado] = await Promise.all([
        apiFetch('/settings/whatsapp-live', { method: 'PUT', body: JSON.stringify(config) }),
        apiFetch('/sorteos/' + sorteoId, { method: 'PUT', body: JSON.stringify({ encabezado, pie_pagina: piePagina, encabezado_auto: encabezadoAuto ? 1 : 0 }) }),
      ]);
      delete actualizado.ok;
      setConfig(actualizado);
      setMsg('✅ Configuración guardada');
      setTimeout(() => setMsg(''), 2000);
    } catch (e) { setMsg(e.message); }
    finally { setGuardando(false); }
  }

  async function copiarTexto(tab, texto) {
    await navigator.clipboard.writeText(texto);
    setCopiado(tab);
    setTimeout(() => setCopiado(''), 1500);
  }

  // Verifica el pago de una carta directo desde la búsqueda por nombre de la
  // "Lista de WhatsApp" — mismo endpoint que "Registro de Cartas Vendidas".
  async function marcarPagado(grupo) {
    setPagandoGrupo(grupo);
    try {
      await apiFetch('/cartones/verificar-pago', { method: 'PUT', body: JSON.stringify({ sorteo_id: sorteoId, numeros: [grupo] }) });
      const d = await apiFetch(`/sorteos/${sorteoId}/whatsapp-live-datos`);
      setDatos(d);
    } finally {
      setPagandoGrupo(null);
    }
  }

  const conjuntos = datos?.conjuntos || [];

  // mirror de lista-texto (backend/routes/sorteos.js) — mantener en sync
  function textoTodo() {
    if (!config) return '';
    const linea = (g) => {
      const num = g.etiquetaEmoji;
      if (g.disponible) return num;
      const marca = g.esRegalo ? ` ${config.regalo_emoji}` : g.pagado ? ` ${config.pagado_emoji}` : '';
      return `${num} ${g.nombre || ''}${marca}`;
    };
    // Los regalos van aparte, bajo su propio subtítulo, y solo los ya asignados (mirror de lista-texto).
    const normales = conjuntos.filter((g) => !g.esRegalo);
    const regalos = conjuntos.filter((g) => g.esRegalo);
    let cuerpo = normales.map(linea).join('\n');
    if (regalos.length) cuerpo += `\n\n${config.regalo_emoji} *CARTONES DE REGALO*\n${regalos.map(linea).join('\n')}`;
    return [encabezadoMostrado, '', cuerpo, '', piePagina].filter((s) => s !== undefined && s !== null).join('\n').trim();
  }

  // mirror de disponibles-texto
  function textoLibres() {
    if (!config) return '';
    const disponibles = conjuntos.filter((g) => g.disponible);
    const total = disponibles.length;
    const enc = config.disponibles_encabezado.replace(/\{color\}/gi, (datos?.sorteo?.color || '').toUpperCase());
    let texto = `${enc}\n\n`;
    if (total) texto += `*Quedan ${total} cartones libres:*\n\n`;
    texto += total ? disponibles.map((g) => g.etiquetaEmoji).join('\n') : 'No quedan cartones disponibles.';
    if (total) texto += `\n\n${config.disponibles_pie}`;
    return texto.trim();
  }

  // mirror de pendientes-texto
  function textoDeudas() {
    if (!config) return '';
    const pendientes = conjuntos.filter((g) => !g.disponible && !g.pagado);
    const total = pendientes.length;
    const linea = (g) => `${g.etiquetaEmoji} ${(g.nombre || 'N/A').toUpperCase()} ${config.pendiente_emoji}`;
    let texto = `${config.pendientes_encabezado}\n\n`;
    if (total) texto += `*Pendientes por pagar: ${total} cartones:*\n\n`;
    texto += total ? pendientes.map(linea).join('\n') : 'No hay cartones pendientes de pago.';
    if (total) texto += `\n\n${config.pendientes_pie}`;
    return texto.trim();
  }

  const totalPendientes = conjuntos.filter((g) => !g.disponible && !g.pagado).length;
  const resultadosNombres = conjuntos.filter((g) => g.nombre && g.nombre.toLowerCase().includes(busqueda.trim().toLowerCase()));
  const TABS = [['todo', 'Todo'], ['libres', 'Libres'], ['deudas', 'Deudas'], ['nombres', 'Nombres']];
  const textareaClass = 'w-full bg-slate-800/70 border border-slate-700 focus:border-bingoaccent focus:outline-none rounded-lg px-3 py-2 text-base leading-relaxed min-h-[130px] resize-y text-slate-100 placeholder-slate-500';
  const textoTabActual = subTab === 'todo' ? textoTodo() : subTab === 'libres' ? textoLibres() : subTab === 'deudas' ? textoDeudas() : '';

  return (
    <Card className="space-y-3">
      <h3 className="font-bold text-violet-100 flex items-center gap-1.5">
        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="#25D366"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.79.47 3.47 1.29 4.93L2 22l5.25-1.38c1.41.77 3.02 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.61 14.02c-.23.65-1.36 1.28-1.87 1.35-.51.07-1.02.31-3.43-.72-2.9-1.24-4.77-4.24-4.91-4.44-.14-.2-1.17-1.56-1.17-2.98 0-1.42.75-2.11 1.02-2.4.27-.29.58-.36.78-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 1.99.9 2.13.07.14.12.31.02.5-.1.19-.15.31-.3.48-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.3 2.33 1.44.29.14.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.38-.24.64-.14.26.1 1.65.78 1.93.92.28.14.47.21.54.33.07.12.07.68-.16 1.33z"/></svg>
        Lista de WhatsApp
      </h3>

      <div className="flex gap-2">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`flex-1 text-sm rounded-xl py-2 border transition ${subTab === key ? 'bg-bingopurple/30 border-bingoaccent text-white' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {(!datos || !config) ? <Spinner /> : (
        <>
          {subTab !== 'nombres' && (
            <div className="flex items-center justify-between gap-2">
              {subTab === 'deudas'
                ? <p className="text-xs text-slate-400">Pendientes por pagar: <b>{totalPendientes}</b> cartones</p>
                : <span />}
              <Button variant="ghost" className="!py-2 !px-5 text-sm" onClick={() => copiarTexto(subTab, textoTabActual)}>
                {copiado === subTab ? '✅ Copiado' : '📋 Copiar'}
              </Button>
            </div>
          )}

          <WhatsappChatFrame titulo="Bingo JY" subtitulo="En línea" logoUrl={logoUrl}>
            {subTab === 'nombres' ? (
              <div className="space-y-2">
                <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar participante..." />
                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                  {busqueda.trim() && resultadosNombres.length === 0 && (
                    <p className="text-sm text-slate-600 text-center bg-white/70 rounded-lg py-2">Sin resultados.</p>
                  )}
                  {resultadosNombres.map((g) => (
                    <div key={g.grupo} className="flex items-center justify-between gap-2 bg-white/80 rounded-lg px-3 py-1.5 text-sm">
                      <span className="text-slate-800">{g.nombre}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <Badge tone="gray">{g.etiquetaEmoji}</Badge>
                        {g.esRegalo ? (
                          <span className="text-emerald-600 text-xs">{config.regalo_emoji} Regalo</span>
                        ) : g.pagado ? (
                          <span className="text-emerald-600 text-xs">{config.pagado_emoji} Pagado</span>
                        ) : (
                          <span className="text-amber-600 text-xs">{config.pendiente_emoji} Pendiente</span>
                        )}
                        {!g.pagado && (
                          <Button
                            variant="success"
                            className="!px-2 !py-1 !text-[11px]"
                            disabled={pagandoGrupo === g.grupo}
                            onClick={() => marcarPagado(g.grupo)}
                          >
                            {pagandoGrupo === g.grupo ? '...' : '✅ Verificar pago'}
                          </Button>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <WhatsappBubble texto={textoTabActual} />
            )}
          </WhatsappChatFrame>
        </>
      )}

      <div className="pt-2 border-t border-slate-700/50">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-slate-300">⚙️ Configuración de Textos</h4>
          <Button variant="ghost" className="!py-1 !px-3 text-xs" onClick={() => setConfigMinimizada((m) => !m)}>
            {configMinimizada ? '▼ Mostrar' : '▲ Minimizar'}
          </Button>
        </div>

        {!configMinimizada && (!config ? <Spinner /> : (
          <div className="space-y-4 mt-3">
            <div className="bg-slate-800/40 border border-slate-700/60 rounded-lg p-3 space-y-2">
              <div className="flex items-center gap-2">
                <input type="checkbox" id="encabezado_auto" checked={encabezadoAuto} onChange={(e) => setEncabezadoAuto(e.target.checked)} className="accent-bingoaccent" />
                <label htmlFor="encabezado_auto" className="text-sm text-slate-200 font-semibold">
                  📋 Usar la información del sorteo en el encabezado de la Lista Completa
                </label>
              </div>
              <p className="text-xs text-slate-500">
                {encabezadoAuto
                  ? 'Marcado: el encabezado se arma solo con el nombre del bingo, la fecha y hora, el costo y las figuras a jugar con su monto, y se actualiza si cambian. Desmárcalo para escribirlo tú.'
                  : 'Sin marcar: el encabezado es el texto que escribas a mano abajo.'}
              </p>
              {encabezadoAuto && (
                <div>
                  <Button variant="ghost" className="!py-2 !text-xs" onClick={pasarAManual}>✏️ Pasar a manual (copiar este texto y editarlo)</Button>
                </div>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <Label>Encabezado — Todo (Lista Completa, de este sorteo)</Label>
                  {estadoEncabezado === 'guardando' && <span className="text-[11px] text-slate-500">Guardando...</span>}
                  {estadoEncabezado === 'guardado' && <span className="text-[11px] text-emerald-400">✓ Guardado</span>}
                  {estadoEncabezado === 'error' && <span className="text-[11px] text-red-400">Error al guardar</span>}
                </div>
                <textarea rows={5} value={encabezadoMostrado} onChange={(e) => setEncabezado(e.target.value)}
                  readOnly={encabezadoAuto}
                  placeholder="Ej: *BINGO MORADO — Hoy 8pm*" className={`${textareaClass} ${encabezadoAuto ? 'opacity-70 cursor-not-allowed' : ''}`} />
                {encabezadoAuto && <p className="text-xs text-emerald-400 mt-1">🔒 Generado con la información del sorteo.</p>}
              </div>
              <div>
                <Label>Pie de página — Todo (de este sorteo)</Label>
                <textarea rows={5} value={piePagina} onChange={(e) => setPiePagina(e.target.value)}
                  placeholder="Ej: Pagos por Pago Móvil al 0412-0000000" className={textareaClass} />
              </div>
              <div>
                <Label>Encabezado — Disponibles</Label>
                <textarea rows={5} value={config.disponibles_encabezado} onChange={(e) => setCampo('disponibles_encabezado', e.target.value)}
                  placeholder="Ej: 🎰 *CARTONES DISPONIBLES — {color}* 🎰" className={textareaClass} />
                <p className="text-xs text-slate-500 mt-1">{'Usá {color} para el color del sorteo.'}</p>
              </div>
              <div>
                <Label>Pie de página — Disponibles</Label>
                <textarea rows={5} value={config.disponibles_pie} onChange={(e) => setCampo('disponibles_pie', e.target.value)} className={textareaClass} />
              </div>
              <div>
                <Label>Encabezado — Pendientes</Label>
                <textarea rows={5} value={config.pendientes_encabezado} onChange={(e) => setCampo('pendientes_encabezado', e.target.value)} className={textareaClass} />
              </div>
              <div>
                <Label>Pie de página — Pendientes</Label>
                <textarea rows={5} value={config.pendientes_pie} onChange={(e) => setCampo('pendientes_pie', e.target.value)} className={textareaClass} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 max-w-[500px]">
              <div>
                <Label>Emoji — Pagado</Label>
                <Input value={config.pagado_emoji} onChange={(e) => setCampo('pagado_emoji', e.target.value)} />
              </div>
              <div>
                <Label>Emoji — Pendiente</Label>
                <Input value={config.pendiente_emoji} onChange={(e) => setCampo('pendiente_emoji', e.target.value)} />
              </div>
              <div>
                <Label>Emoji — Regalo</Label>
                <Input value={config.regalo_emoji} onChange={(e) => setCampo('regalo_emoji', e.target.value)} />
              </div>
            </div>
            {msg && <div className={`text-sm ${msg.startsWith('✅') ? 'text-emerald-400' : 'text-red-400'}`}>{msg}</div>}
            <Button disabled={guardando} onClick={guardarConfig}>{guardando ? 'Guardando...' : 'Guardar configuración'}</Button>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ===========================================================================
// ADMIN · MÓDULO DE VENTAS Y GANANCIAS
// ===========================================================================
// Ventas: comprobantes YA resueltos (verificados, rechazados o con las cartas liberadas) cuya imagen todavía existe
// (se borra 24 h después de resolverse). Para volver a ver una captura sin esperar a que otra compra la repita.
function ComprobantesResueltos() {
  const [recientes, setRecientes] = useState([]);
  const [ampliada, setAmpliada] = useState(null);
  const [cargado, setCargado] = useState(false);
  function cargar() {
    apiFetch('/ventas/comprobantes-recientes').then((d) => { setRecientes(d.ventas || []); setCargado(true); }).catch(() => setCargado(true));
  }
  useEffect(() => {
    cargar();
    socket.on('compra-resuelta', cargar);
    socket.on('compra-por-verificar', cargar);
    socket.on('sorteos-cambio', cargar);
    const t = setInterval(cargar, 30000);
    return () => { clearInterval(t); socket.off('compra-resuelta', cargar); socket.off('compra-por-verificar', cargar); socket.off('sorteos-cambio', cargar); };
  }, []);
  const esPdf = (u) => /\.pdf$/i.test(u || '');
  const etiquetaRes = { verificada: ['✅ Verificado', 'text-emerald-300'], rechazada: ['🚫 Rechazado', 'text-red-300'], vencida: ['⌛ Vencido', 'text-slate-300'], liberada: ['↩️ Cartas liberadas', 'text-amber-300'] };
  return (
    <Card className="space-y-3">
      <h3 className="font-bold text-violet-100 flex items-center gap-2">🧾 Comprobantes de pago {recientes.length > 0 && <Badge tone="gray">{recientes.length}</Badge>}</h3>
      <p className="text-[11px] text-slate-400 -mt-2">Ya verificados o rechazados. Cada imagen se borra sola 24 horas después de resolverse; la huella queda guardada para avisarte si se vuelve a usar.</p>
      {cargado && !recientes.length && <p className="text-sm text-slate-500">No hay comprobantes de las últimas 24 horas.</p>}
      {recientes.map((v) => {
        const [txt, color] = v.fiado ? ['📒 Fiado (debe el pago)', 'text-amber-300'] : (etiquetaRes[v.resolucion] || etiquetaRes.liberada);
        return (
          <div key={v.id} className="bg-slate-800/40 rounded-xl p-3 flex flex-wrap items-center gap-3">
            {esPdf(v.comprobante)
              ? <a href={v.comprobante} target="_blank" rel="noopener noreferrer" className="w-16 h-16 rounded-lg bg-slate-700 flex items-center justify-center text-2xl shrink-0">📄</a>
              : <button type="button" onClick={() => setAmpliada(v.comprobante)} className="shrink-0"><img src={v.comprobante} alt="Comprobante" className="w-16 h-16 object-cover rounded-lg border border-slate-600" /></button>}
            <div className="flex-1 min-w-[180px] text-sm">
              <div className="font-bold text-slate-100">{v.jugador} {v.whatsapp && <span className="text-xs font-normal text-slate-400">· {v.whatsapp}</span>} <span className={`text-xs ${color}`}>{txt}</span></div>
              <div className="text-slate-300">Sorteo #{v.sorteoId} · carta(s) <b className="text-violet-300">{v.cartas.join(', ')}</b> · <b className="text-emerald-400">{money(v.monto)}</b>{v.referencia && <> · 🔢 <b className="text-amber-300 tracking-widest">****{v.referencia}</b></>}</div>
              {v.motivo && <div className="text-xs text-slate-400">Motivo: {v.motivo}</div>}
              {v.imagenRepetida && <div className="text-xs font-bold text-red-300">{v.imagenRepetida.rechazada ? '⛔ Esta imagen ya fue RECHAZADA antes' : '🚨 Esta imagen ya se usó'} en la compra #{v.imagenRepetida.ventaId} de {v.imagenRepetida.jugador}</div>}
              <div className="text-xs text-slate-500">Enviado: {v.enviadoEn}{v.resueltaEn ? ` · Resuelto: ${v.resueltaEn}` : ''}</div>
            </div>
          </div>
        );
      })}
      {ampliada && (
        <Modal title="Comprobante de pago" onClose={() => setAmpliada(null)} wide>
          <img src={ampliada} alt="Comprobante" className="w-full max-h-[75vh] object-contain rounded-lg bg-black" />
        </Modal>
      )}
    </Card>
  );
}

function AdminVentas() {
  const [kpis, setKpis] = useState(null);
  const [premios, setPremios] = useState([]);
  const [ganadores, setGanadores] = useState([]);
  const [historial, setHistorial] = useState([]);

  function load() {
    apiFetch('/ventas/kpis').then((d) => setKpis(d));
    apiFetch('/ventas/premios-activos').then((d) => setPremios(d.sorteos));
    apiFetch('/ventas/ganadores').then((d) => setGanadores(d.ganadores));
    apiFetch('/ventas/historial').then((d) => setHistorial(d.ventas));
  }
  useEffect(() => {
    socket.on('sorteos-cambio', load);
    return () => socket.off('sorteos-cambio', load);
  }, []);
  useEffect(load, []);

  async function pagar(id) { await apiFetch(`/ventas/ganadores/${id}/pagar`, { method: 'PUT' }); load(); }
  async function revertirGanadorHistorico(g) {
    if (!confirm(`¿Revertir a ${g.nombre || 'este ganador'} en "${g.patron}" (Sorteo #${g.sorteo_id})?\n\nSe le quita el premio y la figura vuelve a estar en juego.`)) return;
    const url = `/ventas/ganadores/${g.id}/revertir`;
    try {
      await apiFetch(url, { method: 'PUT', body: JSON.stringify({}) });
    } catch (e) {
      if (!/pagado/.test(e.message)) { alert(e.message); return; }
      if (!confirm(`${e.message}\n\n¿Revertir de todas formas?`)) return;
      try { await apiFetch(url, { method: 'PUT', body: JSON.stringify({ confirmarPagado: true }) }); } catch (e2) { alert(e2.message); return; }
    }
    load();
  }

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-violet-100">Ventas y Ganancias</h2>

      <div className="grid sm:grid-cols-1 lg:grid-cols-3 gap-4">
        <Card><div className="text-xs text-slate-400">Ventas del Mes</div><div className="text-2xl font-black text-violet-200">{kpis ? money(kpis.ventasMes) : '—'}</div></Card>
        <Card><div className="text-xs text-slate-400">Tu Ganancia del Mes</div><div className="text-2xl font-black text-emerald-400">{kpis ? money(kpis.gananciaMes) : '—'}</div></Card>
        <Card><div className="text-xs text-slate-400">Histórico Recaudado</div><div className="text-2xl font-black text-violet-200">{kpis ? money(kpis.historicoRecaudado) : '—'}</div></Card>
      </div>

      <ComprobantesResueltos />

      <Card>
        <h3 className="font-bold text-violet-100 mb-3">Premios Acumulados — Sorteos en Ejecución</h3>
        <div className="flex gap-3 overflow-x-auto">
          {premios.map((s) => (
            <div key={s.id} className="shrink-0 bg-slate-800/60 border border-bingopurple/30 rounded-xl px-4 py-3 min-w-[180px]">
              <div className="text-xs text-slate-400">#{s.id} · {s.color}</div>
              <div className="text-lg font-black text-violet-300">{money(s.premioAcumulado)}</div>
              <Badge tone={s.estatus === 'en_juego' ? 'yellow' : 'green'}>{s.estatus}</Badge>
            </div>
          ))}
          {!premios.length && <span className="text-slate-500 text-sm">No hay sorteos activos.</span>}
        </div>
      </Card>

      <Card className="overflow-x-auto">
        <h3 className="font-bold text-violet-100 mb-3">Ganadores Históricos</h3>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-400 border-b border-slate-800">
            <th className="py-2 pr-3">Sorteo</th><th className="py-2 pr-3">Usuario</th><th className="py-2 pr-3">Patrón</th><th className="py-2 pr-3">Premio</th><th className="py-2 pr-3">Fecha</th><th className="py-2 pr-3">Estado</th><th className="py-2 pr-3">Acción</th>
          </tr></thead>
          <tbody>
            {ganadores.map((g) => (
              <tr key={g.id} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                <td className="py-2 pr-3">#{g.sorteo_id} · {g.color}</td>
                <td className="py-2 pr-3">{g.nombre}{g.jugadoPorNombre && <span className="text-amber-500 text-xs"> (JUGADO POR {g.jugadoPorNombre})</span>}</td>
                <td className="py-2 pr-3 text-slate-400">{g.patron}</td>
                <td className="py-2 pr-3 font-semibold text-violet-300">{money(g.premio)}</td>
                <td className="py-2 pr-3 text-slate-400">{g.fecha}</td>
                <td className="py-2 pr-3"><Badge tone={g.pagado ? 'green' : 'yellow'}>{g.pagado ? 'Pagado' : 'Pendiente'}</Badge></td>
                <td className="py-2 pr-3"><div className="flex gap-2">{!g.pagado && <Button variant="success" onClick={() => pagar(g.id)}>Marcar Pagado</Button>}<Button variant="ghost" onClick={() => revertirGanadorHistorico(g)} title="Quitar a este ganador y reactivar la figura">↩ Revertir</Button></div></td>
              </tr>
            ))}
            {!ganadores.length && <tr><td colSpan="7" className="text-center text-slate-500 py-6">Aún no hay ganadores registrados.</td></tr>}
          </tbody>
        </table>
      </Card>

      <Card className="overflow-x-auto">
        <h3 className="font-bold text-violet-100 mb-3">Historial Detallado de Ventas</h3>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-400 border-b border-slate-800">
            <th className="py-2 pr-3">N° Transacción</th><th className="py-2 pr-3">Sorteo</th><th className="py-2 pr-3">Cartones</th><th className="py-2 pr-3">Usuario</th><th className="py-2 pr-3">Monto</th><th className="py-2 pr-3">Fecha</th><th className="py-2 pr-3">Estatus</th>
          </tr></thead>
          <tbody>
            {historial.map((v) => (
              <tr key={v.id} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                <td className="py-2 pr-3 text-slate-400">{v.numero_transaccion}</td>
                <td className="py-2 pr-3">#{v.sorteo_id}</td>
                <td className="py-2 pr-3 text-slate-400">{v.cartones_ids.length} cartón(es)</td>
                <td className="py-2 pr-3">{v.nombre}</td>
                <td className="py-2 pr-3 font-semibold">{money(v.monto)}</td>
                <td className="py-2 pr-3 text-slate-400">{v.fecha}</td>
                <td className="py-2 pr-3"><Badge tone={v.estatus === 'completado' ? 'green' : 'gray'}>{v.estatus}</Badge></td>
              </tr>
            ))}
            {!historial.length && <tr><td colSpan="7" className="text-center text-slate-500 py-6">Sin ventas registradas.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

// ===========================================================================
// ADMIN · MÓDULO DE JUGADORES (registros temporales, solo lectura)
// ===========================================================================
function AdminJugadores() {
  const [jugadores, setJugadores] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [verCartones, setVerCartones] = useState(null);
  const [cartonesJugador, setCartonesJugador] = useState([]);
  const [pagandoGrupo, setPagandoGrupo] = useState(null);
  const [msg, setMsg] = useState('');
  const [editando, setEditando] = useState(null); // { id, nombre } mientras se cambia el nombre de alguien
  const [guardandoNombre, setGuardandoNombre] = useState(false);
  const [editandoTel, setEditandoTel] = useState(null); // { id, texto, pais } mientras se añade/cambia el WhatsApp de alguien
  const [guardandoTel, setGuardandoTel] = useState(false);
  const [soloSinNumero, setSoloSinNumero] = useState(false);

  // Añade (o cambia) el WhatsApp de una persona que estaba registrada sin número. Vacío lo borra.
  async function guardarTelefono() {
    if (!editandoTel || guardandoTel) return;
    const pais = PAISES.find((x) => x.id === editandoTel.pais) || PAISES[0];
    setGuardandoTel(true);
    setMsg('');
    try {
      await apiFetch('/jugadores/' + editandoTel.id, { method: 'PUT', body: JSON.stringify({ whatsapp: editandoTel.texto.trim(), pais: pais.cod }) });
      setEditandoTel(null);
      load();
    } catch (e) { setMsg('❌ ' + e.message); }
    setGuardandoTel(false);
  }

  async function guardarNombre() {
    if (!editando || guardandoNombre) return;
    const nombre = editando.nombre.replace(/\s+/g, ' ').trim();
    if (nombre.length < 2) { setMsg('❌ Escribe el nombre'); return; }
    setGuardandoNombre(true);
    setMsg('');
    try {
      await apiFetch('/jugadores/' + editando.id, { method: 'PUT', body: JSON.stringify({ nombre }) });
      setEditando(null);
      load();
    } catch (e) { setMsg('❌ ' + e.message); }
    setGuardandoNombre(false);
  }

  function load() {
    setLoading(true);
    apiFetch('/jugadores' + (q ? '?q=' + encodeURIComponent(q) : '')).then((d) => setJugadores(d.jugadores)).finally(() => setLoading(false));
  }
  useEffect(load, [q]);

  async function eliminar(j) {
    if (!confirm(`¿Eliminar el registro de ${j.nombre}?`)) return;
    setMsg('');
    try {
      await apiFetch(`/jugadores/${j.id}`, { method: 'DELETE' });
      load();
    } catch (e) { setMsg(`❌ ${e.message}`); }
  }
  async function abrirCartones(j) {
    setVerCartones(j);
    const d = await apiFetch(`/cartones/jugador/${j.id}`);
    setCartonesJugador(d.cartones);
  }
  // Verifica el pago de una carta puntual del jugador, sin tener que ir a
  // buscarla dentro del sorteo — usa el mismo endpoint que "Registro de
  // Cartas Vendidas" (por número/grupo), solo que disparado desde aquí.
  async function marcarPagadoJugador(sorteoId, grupo) {
    const clave = `${sorteoId}-${grupo}`;
    setPagandoGrupo(clave);
    try {
      await apiFetch('/cartones/verificar-pago', { method: 'PUT', body: JSON.stringify({ sorteo_id: sorteoId, numeros: [grupo] }) });
      const d = await apiFetch(`/cartones/jugador/${verCartones.id}`);
      setCartonesJugador(d.cartones);
    } finally {
      setPagandoGrupo(null);
    }
  }

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-violet-100">Jugadores</h2>
      <p className="text-sm text-slate-400 -mt-4">Registros temporales creados al ingresar con nombre y WhatsApp. No manejan clave ni saldo.</p>

      <Card>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-violet-100">Sesiones de Jugadores</h3>
          <Input placeholder="Buscar por nombre o WhatsApp..." className="w-64" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-300 mb-3 cursor-pointer select-none">
          <input type="checkbox" checked={soloSinNumero} onChange={(e) => setSoloSinNumero(e.target.checked)} className="accent-bingoaccent" />
          Mostrar solo a las personas sin número de WhatsApp ({jugadores.filter((j) => !j.whatsapp).length})
        </label>
        {msg && <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 mb-3">{msg}</div>}
        {loading ? <Spinner /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-400 border-b border-slate-800">
                <th className="py-2 pr-3">Nombre</th><th className="py-2 pr-3">WhatsApp</th><th className="py-2 pr-3">Comprado</th><th className="py-2 pr-3">Cartones Activos</th><th className="py-2 pr-3">Ingresó</th><th className="py-2 pr-3">Acciones</th>
              </tr></thead>
              <tbody>
                {jugadores.filter((j) => !soloSinNumero || !j.whatsapp).map((j) => (
                  <tr key={j.id} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                    <td className="py-2 pr-3 font-semibold">
                      {editando && editando.id === j.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            autoFocus value={editando.nombre} maxLength={80}
                            onChange={(e) => setEditando({ ...editando, nombre: e.target.value })}
                            onKeyDown={(e) => { if (e.key === 'Enter') guardarNombre(); if (e.key === 'Escape') setEditando(null); }}
                            className="w-48 bg-slate-800/70 border border-slate-700 focus:border-bingoaccent focus:outline-none rounded-lg px-2 py-1 text-sm text-slate-100"
                          />
                          <button type="button" onClick={guardarNombre} disabled={guardandoNombre} title="Guardar el nombre" className="text-emerald-400 hover:text-emerald-300 font-bold disabled:opacity-40">✔</button>
                          <button type="button" onClick={() => setEditando(null)} title="Cancelar" className="text-slate-400 hover:text-white">✖</button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          {j.nombre}
                          <button type="button" onClick={() => { setMsg(''); setEditando({ id: j.id, nombre: j.nombre }); }} title="Editar el nombre" className="text-slate-400 hover:text-violet-300 text-xs">✏️</button>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-slate-400">
                      {editandoTel && editandoTel.id === j.id ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <select
                            aria-label="País del número"
                            value={editandoTel.pais} onChange={(e) => setEditandoTel({ ...editandoTel, pais: e.target.value })}
                            className="bg-slate-800/70 border border-slate-700 rounded-lg px-1.5 py-1 text-sm text-slate-100"
                          >
                            {PAISES.map((x) => <option key={x.id} value={x.id}>{x.bandera} +{x.cod}</option>)}
                          </select>
                          <input
                            autoFocus type="tel" inputMode="numeric" value={editandoTel.texto} maxLength={20}
                            placeholder="412 1234567"
                            onChange={(e) => setEditandoTel({ ...editandoTel, texto: e.target.value.replace(/[^\d\s+-]/g, '') })}
                            onKeyDown={(e) => { if (e.key === 'Enter') guardarTelefono(); if (e.key === 'Escape') setEditandoTel(null); }}
                            className="w-36 bg-slate-800/70 border border-slate-700 focus:border-bingoaccent focus:outline-none rounded-lg px-2 py-1 text-sm text-slate-100"
                          />
                          <button type="button" onClick={guardarTelefono} disabled={guardandoTel} title="Guardar el número" className="text-emerald-400 hover:text-emerald-300 font-bold disabled:opacity-40">✔</button>
                          <button type="button" onClick={() => setEditandoTel(null)} title="Cancelar" className="text-slate-400 hover:text-white">✖</button>
                        </div>
                      ) : j.whatsapp ? (
                        <span className="inline-flex items-center gap-1.5">
                          {formatoWhatsapp(j.whatsapp)}
                          <button type="button" onClick={() => { setMsg(''); setEditandoTel({ id: j.id, texto: '', pais: 'VE' }); }} title="Cambiar el número" className="text-slate-400 hover:text-violet-300 text-xs">✏️</button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { setMsg(''); setEditandoTel({ id: j.id, texto: '', pais: 'VE' }); }}
                          className="text-xs font-bold rounded-lg px-2 py-1 border border-amber-400/60 text-amber-300 hover:bg-amber-400/10"
                        >➕ Añadir número</button>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-slate-400">{money(j.total_comprado)}</td>
                    <td className="py-2 pr-3"><button onClick={() => abrirCartones(j)} className="text-violet-300 underline">{j.cartones_activos} cartón(es)</button></td>
                    <td className="py-2 pr-3 text-slate-400">{j.created_at}</td>
                    <td className="py-2 pr-3">
                      <Button variant="danger" onClick={() => eliminar(j)}>🗑️</Button>
                    </td>
                  </tr>
                ))}
                {!jugadores.length && <tr><td colSpan="6" className="text-center text-slate-500 py-8">Sin jugadores registrados.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {verCartones && (
        <Modal title={`Cartones de ${verCartones.nombre}`} onClose={() => setVerCartones(null)} wide>
          <div className="grid sm:grid-cols-2 gap-3">
            {/* Se agrupa por sorteo+grupo (no solo grupo) porque el mismo número
                de carta puede repetirse en sorteos distintos. */}
            {[...new Map(cartonesJugador.map((c) => [`${c.sorteo_id}-${c.grupo}`, c])).keys()].map((clave) => {
              const cards = cartonesJugador.filter((c) => `${c.sorteo_id}-${c.grupo}` === clave);
              const grupo = cards[0].grupo;
              const sorteoId = cards[0].sorteo_id;
              const pagado = cards.every((c) => c.estado === 'pagado');
              return (
                <div key={clave} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={pagado ? 'green' : 'yellow'}>{pagado ? '⭐ Pagado' : '⏳ Pendiente'}</Badge>
                    {!pagado && (
                      <Button
                        variant="success"
                        className="!px-2 !py-1 !text-xs"
                        disabled={pagandoGrupo === clave}
                        onClick={() => marcarPagadoJugador(sorteoId, grupo)}
                      >
                        {pagandoGrupo === clave ? 'Verificando...' : '✅ Verificar pago'}
                      </Button>
                    )}
                  </div>
                  {cards.length > 1 ? (
                    <ComboCard grupo={grupo} color={cards[0].color} cartones={cards} legible />
                  ) : (
                    <MiniCard carton={cards[0]} legible />
                  )}
                </div>
              );
            })}
            {!cartonesJugador.length && <span className="text-slate-500 text-sm">Este jugador no tiene cartones activos.</span>}
          </div>
        </Modal>
      )}
    </div>
  );
}

// Recordatorio de pago para el jugador: mientras tenga al menos un cartón
// pendiente (estado 'vendido', sin verificar) Y el admin haya activado el
// recordatorio (ver RecordatorioPagoConfig, en el Panel Sorteador), habla
// el mensaje en voz cada minuto -- funciona aunque el jugador cambie de
// pestaña o minimice, siempre que el navegador no mate esta pestaña. Ofrece
// además activar notificaciones push nativas, que SÍ llegan con el
// navegador minimizado/cerrado (pero sin voz, solo el aviso del sistema —
// limitación real de los navegadores, no de esta app). Es autocontenido
// (pide sus propios datos) para poder colgarlo en cualquier lugar de la UI
// del jugador sin depender del estado interno de UserJugar.
function RecordatorioPago() {
  const [config, setConfig] = useState(null); // { activo, texto }
  const [tienePendientes, setTienePendientes] = useState(false);
  const [permiso, setPermiso] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const [activando, setActivando] = useState(false);
  const [errorActivar, setErrorActivar] = useState('');
  const vozIntervalRef = useRef(null);

  useEffect(() => {
    apiFetch('/settings/recordatorio-pago/publico').then(setConfig).catch(() => {});
  }, []);

  // "Pendiente" = cartón PROPIO apartado sin verificar en un sorteo que todavía
  // no ha empezado (lo decide el servidor). Antes se miraba solo la lista
  // cargada al abrir la pantalla, que quedaba desactualizada: seguía hablando
  // aunque el admin ya hubiera verificado el pago o el juego hubiera arrancado.
  async function hayPendientes() {
    try {
      const d = await apiFetch('/cartones/pendientes-pago');
      return d.pendientes > 0;
    } catch { return null; } // sin conexión: no se cambia nada
  }
  function chequearPendientes() {
    hayPendientes().then((v) => { if (v !== null) setTienePendientes(v); });
  }
  useEffect(() => {
    chequearPendientes();
    // Además de los eventos del socket (que solo llegan si el jugador está en la
    // sala del sorteo), se revisa cada 30 s y al volver a la pestaña.
    const t = setInterval(chequearPendientes, 30000);
    const alVolver = () => { if (!document.hidden) chequearPendientes(); };
    document.addEventListener('visibilitychange', alVolver);
    const chequearSeguido = conPausa(chequearPendientes, 3000); // cada bolilla avisa a todos: se junta en una sola consulta
    socket.on('cartones-actualizados', chequearSeguido);
    socket.on('cartones-vendidos', chequearPendientes);
    socket.on('sorteos-cambio', chequearPendientes);
    return () => {
      clearInterval(t);
      chequearSeguido.cancel();
      document.removeEventListener('visibilitychange', alVolver);
      socket.off('cartones-actualizados', chequearSeguido);
      socket.off('cartones-vendidos', chequearPendientes);
      socket.off('sorteos-cambio', chequearPendientes);
    };
  }, []);

  // Voz cada minuto mientras la pestaña siga abierta -- se re-arma solo si
  // cambia el texto/activo/pendientes, nunca deja timers duplicados vivos.
  useEffect(() => {
    clearInterval(vozIntervalRef.current);
    if (!config?.activo || !tienePendientes) return;
    // Se vuelve a confirmar con el servidor justo antes de hablar: si el pago ya
    // se verificó o el sorteo ya empezó, calla y apaga el recordatorio.
    const hablar = async () => {
      const v = await hayPendientes();
      if (v === false) { setTienePendientes(false); return; }
      if (v) anunciarTexto(config.texto);
    };
    hablar();
    vozIntervalRef.current = setInterval(hablar, 60000);
    return () => clearInterval(vozIntervalRef.current);
  }, [config?.activo, config?.texto, tienePendientes]);

  async function activarPush() {
    if (activando) return;
    setActivando(true);
    setErrorActivar('');
    try {
      const perm = await Notification.requestPermission();
      setPermiso(perm);
      if (perm !== 'granted') return;
      const reg = await navigator.serviceWorker.register('/sw.js');
      const { publicKey } = await apiFetch('/push/vapid-public-key');
      if (!publicKey) { setErrorActivar('El servidor todavía no tiene notificaciones configuradas'); return; }
      const existente = await reg.pushManager.getSubscription();
      const sub = existente || await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await apiFetch('/push/suscribir', { method: 'POST', body: JSON.stringify(sub.toJSON()) });
    } catch (e) {
      setErrorActivar('No se pudo activar: ' + e.message);
    } finally {
      setActivando(false);
    }
  }

  if (!config?.activo || !tienePendientes) return null;

  return (
    <div className="rounded-xl border-2 border-amber-500/40 bg-amber-500/10 px-4 py-3 mb-4 flex items-center justify-between gap-3 flex-wrap">
      <div className="text-sm text-amber-200">⏰ {config.texto}</div>
      {permiso === 'granted' && <div className="text-xs text-amber-300/80 shrink-0">🔔 Notificaciones activadas</div>}
      {permiso === 'denied' && <div className="text-xs text-amber-300/80 shrink-0">🔕 Notificaciones bloqueadas por el navegador</div>}
      {permiso !== 'granted' && permiso !== 'denied' && permiso !== 'unsupported' && (
        <Button variant="ghost" className="!py-1 !px-3 text-xs shrink-0" disabled={activando} onClick={activarPush}>
          {activando ? 'Activando...' : '🔔 Activar notificación'}
        </Button>
      )}
      {errorActivar && <div className="text-xs text-red-400 w-full">{errorActivar}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// TIENDA DE CARTONES (jugador) — directo al grano: precio, buscador, números
// grandes para tocar y una barra fija abajo con el total y el botón de apartar.
// Las figuras y premios quedan plegados (no ocupan pantalla).
// ---------------------------------------------------------------------------
const TILES_POR_PAGINA = 120;

// Aviso bien visible cuando no hay cartones para comprar (sin sorteo activo, ventas cerradas o todo vendido).
function AvisoSinCartones({ detalle, espera = true }) {
  return (
    <div role="alert" className="rounded-3xl text-center bg-red-500/15 border-2 border-red-500/60 text-red-100 py-8 px-4 space-y-2 shadow-glow">
      <div className="text-5xl">🚫</div>
      <div className="text-2xl sm:text-3xl font-black uppercase tracking-tight">Cartones no disponibles</div>
      {espera && <div className="text-lg sm:text-xl font-bold text-amber-200">Espera el próximo sorteo</div>}
      {detalle && <div className="text-sm text-red-200/90">{detalle}</div>}
    </div>
  );
}

function TiendaCartones({
  sorteo, patrones, gruposMap, seleccionados, setSeleccionados, toggleNumero,
  cantidadAzar, setCantidadAzar, elegirAzar, onConfirmar, comprando, error,
  montoAPagar, gruposSeleccionados, onCambiarSorteo, avisoLimite,
}) {
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState('libres'); // 'libres' | 'todos' | 'elegidos'
  const [visibles, setVisibles] = useState(TILES_POR_PAGINA);
  const [confirmando, setConfirmando] = useState(false);
  const [msgBusqueda, setMsgBusqueda] = useState('');
  const [verGrupo, setVerGrupo] = useState(null); // cartón abierto en grande (vista previa)

  // Una "unidad" es lo que se compra: un cartón suelto (grupo === numero) o un combo.
  const unidades = useMemo(() => {
    return [...gruposMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([grupo, cards]) => ({
        grupo,
        cards,
        libre: cards.every((c) => c.estado === 'disponible'),
        elegido: cards.every((c) => seleccionados.has(c.numero)),
      }));
  }, [gruposMap, seleccionados]);

  const porGrupo = useMemo(() => new Map(unidades.map((u) => [u.grupo, u])), [unidades]);
  const libres = useMemo(() => unidades.filter((u) => u.libre).length, [unidades]);
  // Lo que el jugador ya tiene en este sorteo (compra pendiente de pago y cartas propias): para avisarle que lo que aparte
  // ahora se SUMA a esa compra y para que sus cartas salgan como suyas, no como "ocupadas".
  const orden = useMiOrden(sorteo.id, `${comprando}|${libres}`);
  const esMia = (g) => orden.propias.find((p) => p.grupo === g);
  const esCombo = sorteo.tipo_venta > 1;
  const palabra = esCombo ? 'combo' : 'cartón';
  const palabraPlural = esCombo ? 'combos' : 'cartones';

  // Buscador: acepta un número ("57"), varios ("5, 9, 12") o rangos ("20-30").
  const buscados = useMemo(() => (busqueda.trim() ? expandirNumeros(busqueda).slice(0, 300) : []), [busqueda]);
  const hayBusqueda = busqueda.trim().length > 0;
  const resultados = buscados.map((n) => ({ n, u: porGrupo.get(n) || null }));
  const encontradosLibres = resultados.filter((r) => r.u && r.u.libre && !r.u.elegido);
  const encontradosElegidos = resultados.filter((r) => r.u && r.u.libre && r.u.elegido).length;

  function agregarEncontrados() {
    const agregar = encontradosLibres;
    if (!agregar.length) return;
    const s = new Set(seleccionados);
    agregar.forEach((r) => r.u.cards.forEach((c) => s.add(c.numero)));
    setSeleccionados(s);
    setMsgBusqueda(`✅ ${agregar.length} ${agregar.length === 1 ? palabra : palabraPlural} agregado${agregar.length === 1 ? '' : 's'} a tu selección`);
    setTimeout(() => setMsgBusqueda(''), 2500);
  }

  const listaGrid = useMemo(() => {
    if (filtro === 'elegidos') return unidades.filter((u) => u.elegido);
    if (filtro === 'libres') return unidades.filter((u) => u.libre);
    return unidades;
  }, [unidades, filtro]);

  const elegidosOrdenados = useMemo(() => unidades.filter((u) => u.elegido).map((u) => u.grupo), [unidades]);
  const cantidadElegida = gruposSeleccionados.size;
  // Sin cantidad previa: el jugador elige directo; el total sale de lo que eligió.
  const cuadra = cantidadElegida > 0;

  function limpiar() { setSeleccionados(new Set()); }

  // "Elegir mis cartones": baja suave hasta el buscador y las fichas (deja espacio por el encabezado fijo de arriba).
  function irAElegir() {
    const el = document.getElementById('seccion-elegir');
    if (!el) return;
    const y = el.getBoundingClientRect().top + window.scrollY - 150;
    window.scrollTo({ top: Math.max(y, 0), behavior: 'smooth' });
  }

  async function confirmar() {
    if (!cantidadElegida) { setConfirmando(false); return; }
    await onConfirmar();
    setConfirmando(false);
  }

  const ficha = (u, grande) => {
    const base = 'tile-carton relative w-full rounded-2xl font-black flex items-center justify-center select-none';
    const tam = grande ? 'h-20 text-3xl' : 'aspect-square text-xl sm:text-2xl';
    if (!u.libre) {
      return (
        <div key={u.grupo} className={`${base} ${tam} bg-slate-800/70 text-slate-600 line-through border-2 border-slate-700/60`} title="Ocupado">
          {u.grupo}
        </div>
      );
    }
    return (
      <div key={u.grupo} className="relative">
      <button
        type="button"
        onClick={() => toggleNumero(u.cards[0])}
        className={`${base} ${tam} border-b-4 ${u.elegido
          ? 'tile-elegido bg-gradient-to-b from-[#6d8bff] to-[#3b63f0] text-white border-[#1f2f9c] ring-4 ring-bingopurple z-10'
          : 'bg-crema text-black border-[#9aa8ff] hover:bg-white'}`}
        aria-pressed={u.elegido}
      >
        {u.grupo}
        {u.elegido && <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-bingopurple text-white text-sm flex items-center justify-center shadow">✓</span>}
      </button>
      <button
        type="button"
        onClick={() => setVerGrupo(u.grupo)}
        title="Abrir este cartón para verlo en grande"
        aria-label={`Ver cartón ${u.grupo}`}
        className="absolute left-1.5 top-1.5 z-20 h-5 px-1.5 rounded-md bg-black/40 text-white text-[10px] font-bold tracking-wide leading-none flex items-center justify-center active:scale-90"
      >VER</button>
      </div>
    );
  };

  const nombreSorteo = sorteo.nombre || '¡Sorteo de hoy!';

  return (
    <div className="pb-28">
      {unidades.length > 0 && libres === 0 && <div className="mb-4"><AvisoSinCartones detalle="Ya se vendieron todos los cartones de este sorteo." /></div>}
      {verGrupo != null && (
        <VerCartonModal
          sorteoId={sorteo.id}
          grupo={verGrupo}
          grupos={unidades.filter((u) => u.libre).map((u) => u.grupo)}
          elegido={!!porGrupo.get(verGrupo)?.elegido}
          onToggle={(g) => { const u = porGrupo.get(g); if (u) toggleNumero(u.cards[0]); }}
          onCambiar={setVerGrupo}
          onClose={() => setVerGrupo(null)}
        />
      )}
      {/* Encabezado: nombre, precio, disponibles */}
      <div className="text-center space-y-3 mb-4">
        <h1 className="text-3xl sm:text-4xl font-black text-white uppercase tracking-tight leading-tight">{nombreSorteo}</h1>
        <div className="inline-flex items-center gap-2 bg-white text-black font-black rounded-full px-5 py-2.5 text-lg sm:text-xl shadow-lg">
          🎫 Costo {esCombo ? `del combo x${sorteo.tipo_venta}` : 'del cartón'}: {money(sorteo.costo)}
        </div>
        {sorteo.fecha_hora && <div className="text-slate-300 text-sm font-bold">📅 {sorteo.fecha_hora.replace('T', ' ')}</div>}
        {onCambiarSorteo && (
          <div><button type="button" onClick={onCambiarSorteo} className="text-sm underline text-slate-300 hover:text-white">Cambiar de sorteo</button></div>
        )}
      </div>

      {orden.pendiente && (
        <div className="rounded-2xl px-4 py-3 text-sm" style={{ background: '#fffbeb', border: '2px solid #f59e0b', color: '#78350f' }}>
          ⚠️ <b>Ya tienes {orden.pendiente.cartas.length === 1 ? 'la carta' : 'las cartas'} {orden.pendiente.cartas.join(', ')} apartada(s) sin pagar</b> (Bs {Number(orden.pendiente.monto || 0).toFixed(2)}).
          Lo que elijas ahora se <b>suma a esa misma compra</b>: pagarás todo junto y el tiempo para pagar se reinicia.
        </div>
      )}
      {orden.propias.length > 0 && (
        <div className="rounded-2xl bg-slate-800/60 border border-slate-700 px-4 py-3 text-sm text-slate-200">
          <div className="font-bold mb-1.5">Tus cartas en este sorteo:</div>
          <div className="flex flex-wrap gap-1.5">
            {orden.propias.map((p) => (
              <span key={p.grupo} className="rounded-full px-2.5 py-1 text-xs font-black" style={p.estado === 'vendido' ? { background: '#fef3c7', color: '#92400e', border: '1px solid #f59e0b' } : { background: '#dcfce7', color: '#166534', border: '1px solid #4ade80' }}>
                {p.grupo} · {p.estado === 'vendido' ? '⏳ tuya, por pagar' : '✅ tuya'}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-3xl overflow-hidden border-2 border-bingopurple/60 shadow-glow">
        <div className="bg-bingoaccent text-black text-center font-black text-xl sm:text-2xl py-3">Disponibles: {libres}</div>

        {/* Sin cantidad previa: total de lo elegido + ir directo a elegir (o uno al azar). */}
        <div className="panel-naranja p-4 sm:p-6 space-y-4">
          <div className="rounded-2xl bg-white text-black text-center py-3 px-3 shadow-[0_3px_0_rgba(0,0,0,.2)]">
            <div className="text-xl sm:text-3xl font-black leading-tight">💰 Total a pagar: {money(cantidadElegida ? montoAPagar : 0)}</div>
            <div className="text-sm font-bold text-black/70 mt-0.5">
              {cantidadElegida
                ? `${cantidadElegida} ${cantidadElegida === 1 ? palabra : palabraPlural} elegido${cantidadElegida === 1 ? '' : 's'} × ${money(sorteo.costo)}`
                : `Toca los números que quieras (${money(sorteo.costo)} c/u)`}
            </div>
          </div>
          <button type="button" onClick={irAElegir} className="btn-amarillo w-full rounded-2xl py-4 text-lg uppercase">
            Elegir mis cartones 👇
          </button>
          <button
            type="button"
            onClick={elegirAzar}
            disabled={libres - cantidadElegida <= 0}
            className="block mx-auto rounded-xl bg-white/90 text-black font-black text-sm px-5 py-2 shadow-[0_3px_0_rgba(0,0,0,.2)] active:scale-95 disabled:opacity-60"
          >
            🎲 Agregar 1 al azar
          </button>
        </div>
      </div>

      {/* Buscador */}
      <div id="seccion-elegir" className="mt-5 rounded-3xl bg-slate-900/85 border-2 border-bingopurple/40 p-4 sm:p-5 space-y-4">
        <div>
          <label htmlFor="buscar-carton" className="block text-white font-black text-lg mb-2">🔎 Buscar mi número</label>
          <div className="relative">
            <input
              id="buscar-carton"
              className="campo-xl !pr-12"
              inputMode="numeric"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value.replace(/[^\d\s,;\-–]/g, ''))}
              placeholder="Ej: 57   ·   5, 9, 12   ·   20-30"
            />
            {hayBusqueda && (
              <button type="button" onClick={() => setBusqueda('')} aria-label="Borrar búsqueda" className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-200 text-black font-black">✕</button>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-2">Escribe un número, varios separados por coma o un rango con guion.</p>
        </div>

        {hayBusqueda && (
          <div className="space-y-3">
            {!buscados.length && <div className="text-slate-300 text-sm">Escribe un número para buscarlo.</div>}
            {buscados.length > 0 && (
              <>
                <div className={`grid gap-3 ${resultados.length === 1 ? 'grid-cols-1' : 'grid-cols-3 sm:grid-cols-5'}`}>
                  {resultados.slice(0, 30).map(({ n, u }) => (
                    u ? (
                      resultados.length === 1 ? (
                        <div key={n} className="flex items-center gap-4">
                          <div className="w-28 shrink-0">{ficha(u, true)}</div>
                          <div className="flex-1 min-w-0">
                            <div className={`font-black text-lg ${u.libre ? 'text-emerald-400' : esMia(u.grupo) ? 'text-amber-300' : 'text-red-400'}`}>{u.libre ? '✅ Disponible' : esMia(u.grupo) ? `🙋 Ya es tuya (${esMia(u.grupo).estado === 'vendido' ? 'apartada, falta pagarla' : 'ya está pagada'})` : '❌ Ya está ocupado'}</div>
                            {u.libre && <div className="text-slate-300 text-sm">{u.elegido ? 'Ya está en tu selección. Toca el número para quitarlo.' : `Toca el número para apartarlo (${money(sorteo.costo)}).`}</div>}
                          </div>
                        </div>
                      ) : (
                        <div key={n}>{ficha(u)}</div>
                      )
                    ) : (
                      <div key={n} className="rounded-2xl bg-slate-800/60 text-slate-500 text-sm font-bold flex items-center justify-center text-center p-2 aspect-square">{n}<br />no existe</div>
                    )
                  ))}
                </div>
                {resultados.length > 30 && <div className="text-xs text-slate-400">Mostrando los primeros 30 de {resultados.length}.</div>}
                {resultados.length > 1 && (
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-sm text-slate-300">
                      {encontradosLibres.length} por agregar · {encontradosElegidos} en tu selección · {resultados.filter((r) => r.u && !r.u.libre).length} ocupado{resultados.filter((r) => r.u && !r.u.libre).length === 1 ? '' : 's'}
                    </div>
                    {encontradosLibres.length > 0 && (
                      <button type="button" onClick={agregarEncontrados} className="btn-amarillo rounded-2xl px-5 py-3 text-base">➕ Agregar los disponibles</button>
                    )}
                  </div>
                )}
                {msgBusqueda && <div className="text-emerald-400 font-bold text-sm">{msgBusqueda}</div>}
              </>
            )}
          </div>
        )}
      </div>

      {error && <div className="mt-4 bg-red-500/15 border-2 border-red-500/60 text-red-200 font-bold rounded-2xl px-4 py-3">⚠️ {error}</div>}

      {/* Cuadrícula de números */}
      <div className="mt-5 rounded-3xl bg-slate-900/85 border-2 border-bingopurple/40 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {[
            { k: 'libres', t: `Disponibles (${libres})` },
            { k: 'todos', t: `Todos (${unidades.length})` },
            { k: 'elegidos', t: `Mis elegidos (${cantidadElegida})` },
          ].map((f) => (
            <button
              key={f.k}
              type="button"
              onClick={() => { setFiltro(f.k); setVisibles(TILES_POR_PAGINA); }}
              className={`rounded-full px-4 py-2 text-sm font-black transition ${filtro === f.k ? 'bg-bingoaccent text-black' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
            >{f.t}</button>
          ))}
        </div>
        {!unidades.length && <div className="text-slate-400 text-center py-8">Cargando {palabraPlural}...</div>}
        {!!unidades.length && !listaGrid.length && (
          <div className="text-slate-400 text-center py-8">
            {filtro === 'elegidos' ? 'Todavía no has elegido ningún número.' : 'No hay números en esta lista.'}
          </div>
        )}
        <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 gap-2.5">
          {listaGrid.slice(0, visibles).map((u) => ficha(u))}
        </div>
        {listaGrid.length > visibles && (
          <button type="button" onClick={() => setVisibles((v) => v + TILES_POR_PAGINA)} className="w-full mt-4 rounded-2xl py-3 font-black bg-slate-800 hover:bg-slate-700 text-white">
            Mostrar más ({listaGrid.length - visibles} restantes)
          </button>
        )}
      </div>

      {/* Figuras y premios: plegado para no ocupar pantalla */}
      <details className="mt-5 rounded-3xl bg-slate-900/85 border-2 border-slate-700/70 p-4 group">
        <summary className="cursor-pointer list-none flex items-center justify-between gap-2 font-black text-white text-lg">
          <span>🏆 Ver la figura en juego y su premio</span>
          <span className="text-bingoaccent text-sm">Premio acumulado: {money(sorteo.premioAcumulado)}</span>
        </summary>
        <div className="mt-3 flex flex-col gap-2">
          {(sorteo.figuras || []).filter((f) => !f.cerrada).map((f) => (
            <div key={f.patron} className="flex items-center gap-2 text-slate-200 text-sm font-bold">
              <PatternGrid mask={patrones.find((p) => p.key === f.patron)?.preview} size={9} badge={badgeDePatron(f.patron)} />
              <span>{f.label} · <span className="text-bingoaccent">{sorteo.modo_premio === 'porcentaje' ? `hasta ${money(f.premioMax)}` : money(f.premio)}</span></span>
            </div>
          ))}
          {!(sorteo.figuras || []).length && <div className="text-slate-400 text-sm">Las figuras se anunciarán antes de empezar.</div>}
        </div>
      </details>

      {avisoLimite && (
        <div role="status" className="fixed bottom-28 inset-x-3 z-50 max-w-md mx-auto rounded-2xl bg-amber-300 text-black font-black text-center px-4 py-3 shadow-lg">
          {avisoLimite}
        </div>
      )}

      {/* Barra fija: total y botón de apartar */}
      {cantidadElegida > 0 && (
        <div className="barra-compra fixed bottom-0 inset-x-0 z-40 bg-black/95 border-t-2 border-bingopurple px-3 py-3 backdrop-blur">
          <div className="max-w-5xl mx-auto flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-xs sm:text-sm text-slate-300 font-bold truncate">
                {cantidadElegida} {cantidadElegida === 1 ? palabra : palabraPlural}: {elegidosOrdenados.slice(0, 8).join(', ')}{elegidosOrdenados.length > 8 ? '…' : ''}
              </div>
              <div className="text-2xl sm:text-3xl font-black text-bingoaccent leading-none mt-0.5">{money(montoAPagar)}</div>
            </div>
            <button type="button" onClick={limpiar} className="text-sm font-bold text-slate-300 underline shrink-0">Limpiar</button>
            <button
              type="button" disabled={comprando}
              onClick={() => setConfirmando(true)}
              className="btn-amarillo rounded-2xl px-5 sm:px-8 py-4 text-lg uppercase shrink-0"
            >
              Apartar
            </button>
          </div>
        </div>
      )}

      {confirmando && (
        <Modal title="Confirma tu selección" onClose={() => !comprando && setConfirmando(false)} centerTitle>
          <div className="space-y-4 text-center">
            <div className="bg-slate-800/70 border border-slate-600 rounded-2xl px-4 py-4">
              <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">{cantidadElegida === 1 ? esCombo ? 'Combo' : 'Cartón' : esCombo ? 'Combos' : 'Cartones'}</div>
              <div className="text-2xl font-black text-bingoaccent break-words">{elegidosOrdenados.join(', ')}</div>
            </div>
            <div className="text-slate-200 text-lg">Total a pagar: <b className="text-white text-2xl">{money(montoAPagar)}</b></div>
            <p className="text-sm text-amber-200 bg-amber-500/10 border border-amber-500/40 rounded-xl px-3 py-2">
              Quedarán apartados a tu nombre. Para confirmarlos debes pagar y enviar tu comprobante.
            </p>
            {error && <div className="text-red-300 text-sm font-bold">⚠️ {error}</div>}
            <button type="button" disabled={comprando} onClick={confirmar} className="btn-amarillo w-full rounded-2xl py-4 text-lg uppercase">
              {comprando ? 'Apartando...' : 'Sí, apartar ahora'}
            </button>
            <button type="button" disabled={comprando} onClick={() => setConfirmando(false)} className="w-full text-slate-300 font-bold underline py-1">Volver a elegir</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cabecera y pestañas del jugador (naranja, como la marca)
// ---------------------------------------------------------------------------
function PlayerShell({ vista, setVista, resumen, children }) {
  const { logoUrl } = useSettings();
  const { user, logout } = useAuth();
  // Quien entró con el enlace de la sala (solo nombre o número de un cartón) puede jugar pero no comprar.
  const pestanas = [
    ...(user.sala ? [] : [{ k: 'comprar', icono: '🎟️', texto: 'Comprar' }]),
    { k: 'jugar', icono: '🎱', texto: 'Mis cartones', badge: resumen.cartas },
  ];
  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 panel-cabecera">
        <div className="max-w-5xl mx-auto px-3 pt-2 pb-2 flex items-center gap-3">
          <img src={logoUrl || 'logo.png'} alt="Bingo JY" className="w-11 h-11 rounded-full object-cover bg-white border-2 border-white shadow shrink-0" />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-white font-black text-lg sm:text-xl truncate">Bingo JY</div>
            <div className="text-white/90 text-xs sm:text-sm font-bold truncate">👋 {user.nombre}{user.whatsapp ? ` · ${formatoWhatsapp(user.whatsapp)}` : ''}</div>
          </div>
          <button type="button" onClick={logout} className="bg-black/25 hover:bg-black/40 text-white font-black text-sm rounded-xl px-3 py-2 shrink-0">Salir</button>
        </div>
        <div className={`max-w-5xl mx-auto px-3 pb-2.5 grid gap-2 ${pestanas.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {pestanas.map((t) => (
            <button
              key={t.k}
              type="button"
              onClick={() => { setVista(t.k); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              className={`rounded-xl py-3 text-base sm:text-lg font-black transition active:scale-[.98] ${vista === t.k ? 'bg-white text-black shadow-lg' : 'bg-black/25 text-white hover:bg-black/35'}`}
            >
              {t.icono} {t.texto}
              {!!t.badge && <span className={`ml-2 inline-flex items-center justify-center min-w-[1.5rem] h-6 px-1.5 rounded-full text-sm ${vista === t.k ? 'bg-bingopurple text-white' : 'bg-bingoaccent text-black'}`}>{t.badge}</span>}
            </button>
          ))}
        </div>
      </header>
      <main className="flex-1 w-full max-w-5xl mx-auto p-3 md:p-6">{children}</main>
    </div>
  );
}

function UserApp() {
  // Con el enlace directo ?ver=sala el jugador cae derecho en la sala de juego.
  const { user } = useAuth();
  const [vistaElegida, setVista] = useState(() => (new URLSearchParams(window.location.search).get('ver') === 'sala' ? 'jugar' : 'comprar')); // 'comprar' | 'jugar'
  // Sesión "solo sala" (entró con su nombre o un número de cartón): siempre en la sala, sin comprar.
  const vista = user && user.sala ? 'jugar' : vistaElegida;
  const [resumen, setResumen] = useState({ cartas: 0, pendientes: 0 });
  return (
    <PlayerShell vista={vista} setVista={setVista} resumen={resumen}>
      <UserJugar vista={vista} setVista={setVista} onResumen={setResumen} />
    </PlayerShell>
  );
}

// ===========================================================================
// USUARIO · JUGAR (selección de sorteo, compra de cartones y sala de juego)
// ===========================================================================
function UserJugar({ vista = 'comprar', setVista = () => {}, onResumen }) {
  const { user, setUser } = useAuth();
  const { soundConfig } = useSettings();
  // Marcado automático del panel de apoyo 1-75 al cantar un número (bot o admin) -- ya
  // no decide si mis cartones se marcan o detectan un bingo (eso pasa siempre, ver
  // marcarNumeroAutomatico en el backend); solo si este panel se va llenando solo
  // mientras juego. Se guarda en el servidor (jugadores.marcado_automatico) para que
  // valga en cualquier dispositivo donde este jugador entre, no solo en este navegador.
  const [guardandoMarcadoAuto, setGuardandoMarcadoAuto] = useState(false);
  async function toggleMarcadoAutomatico(e) {
    const activo = e.target.checked;
    setUser((u) => (u ? { ...u, marcadoAutomatico: activo } : u)); // optimista
    setGuardandoMarcadoAuto(true);
    try {
      await apiFetch('/auth/jugador/marcado-automatico', { method: 'PUT', body: JSON.stringify({ activo }) });
    } catch (e) {
      setUser((u) => (u ? { ...u, marcadoAutomatico: !activo } : u)); // revierte si falló
    } finally {
      setGuardandoMarcadoAuto(false);
    }
  }
  const [patrones, setPatrones] = useState([]);
  const [sorteosActivos, setSorteosActivos] = useState([]);
  const [sorteosCargados, setSorteosCargados] = useState(false); // para no mostrar "sin sorteo" mientras todavía carga
  const [selectedSorteoId, setSelectedSorteoId] = useState(null);
  const [cartonesGrid, setCartonesGrid] = useState([]);
  const [seleccionados, setSeleccionados] = useState(new Set());
  const [cantidadAzar, setCantidadAzar] = useState(1);
  const [avisoLimite, setAvisoLimite] = useState('');
  const [comprando, setComprando] = useState(false);
  const [error, setError] = useState('');
  const [comprado, setComprado] = useState(0); // dispara refresco de "mis sorteos" tras confirmar
  const [compraInfo, setCompraInfo] = useState(null);
  const [pagoVenta, setPagoVenta] = useState(null); // compra apartada que se está pagando (modal de pago móvil)

  // Vista de la sala de juego: "lado" (panel al costado, fijo/compacto) o
  // "apilado" (como era antes: panel arriba a todo el ancho, cartones abajo
  // más grandes). Se recuerda la preferencia del jugador entre sesiones.
  const [vistaJuego, setVistaJuego] = useState(() => localStorage.getItem('bingo_vista_juego') || 'lado');
  useEffect(() => { localStorage.setItem('bingo_vista_juego', vistaJuego); }, [vistaJuego]);

  // Anuncio por voz de cada número cantado (ver anunciarNumero más abajo) --
  // encendida por defecto, cada jugador puede apagarla para sí mismo sin que
  // afecte al resto (independiente del interruptor del admin, que decide si
  // la función existe siquiera para este sorteo).
  const [vozActiva, setVozActiva] = useState(() => {
    const guardado = localStorage.getItem('bingo_voz_anunciante');
    return guardado === null ? true : guardado === '1';
  });
  useEffect(() => { localStorage.setItem('bingo_voz_anunciante', vozActiva ? '1' : '0'); }, [vozActiva]);
  // null = todavía no se estableció la base al entrar/reconectar -- evita
  // recitar todo el historial de números ya cantados, solo los nuevos de acá
  // en adelante (mismo criterio que primeraCargaSorteoRef, más abajo).
  const numerosHabladosRef = useRef(null);
  const vozActivaRef = useRef(vozActiva);
  vozActivaRef.current = vozActiva;

  const [juegoSorteoId, setJuegoSorteoId] = useState(null);
  const [misCartones, setMisCartones] = useState([]);
  const [jugando, setJugando] = useState(false);
  const [misSorteos, setMisSorteos] = useState([]);
  const [proximos, setProximos] = useState([]); // cartas que compró de otro sorteo todavía no activado en la sala de juego
  const [sorteoJuego, setSorteoJuego] = useState(null);
  const sorteoJuegoRef = useRef(sorteoJuego);
  sorteoJuegoRef.current = sorteoJuego;

  // Música de tensión: solo suena mientras haya al menos un cartón "cerca de
  // ganar" (ver también el efecto de abajo que dispara el aviso puntual).
  const hayTension = useMemo(() => misCartones.some((c) => (c.cercaDeGanar || []).length > 0), [misCartones]);
  const { duckMusica, unduckMusica } = useMusicaTension(hayTension, soundConfig.musica);
  const duckMusicaRef = useRef(duckMusica);
  duckMusicaRef.current = duckMusica;
  const unduckMusicaRef = useRef(unduckMusica);
  unduckMusicaRef.current = unduckMusica;

  // Precarga en segundo plano de las voces en RAM para que cada bolilla suene
  // al instante (<10 ms) sin esperar descargas por red durante el sorteo.
  useEffect(() => {
    if (!juegoSorteoId || !vozActiva || !sorteoJuego || !sorteoJuego.vozAnuncianteActiva) return;
    const extraidos = sorteoJuego.numerosExtraidos || [];
    precargarVocesBase(extraidos);
    if (extraidos.length >= 24) precargarVocesJerga(extraidos);
    if (user && user.nombre) {
      const figs = sorteoJuego.figuras || [];
      const hayLleno = figs.some((f) => (f.patron === 'carton_lleno' || f.patron === 'carton_lleno_picado') && !(f.ganadores && f.ganadores.length));
      if (hayLleno && extraidos.length >= 12) precargarAnimoCartonLleno(user.nombre);
    }
  }, [juegoSorteoId, vozActiva, sorteoJuego && sorteoJuego.vozAnuncianteActiva, sorteoJuego && (sorteoJuego.numerosExtraidos || []).length, user && user.nombre]);
  // IDs de cartones que puedo ver en mi sala (propios + los que juego por
  // delegación de otro) — para decidir "¡Ganaste!" contra la carta que ganó,
  // no solo contra el dueño (quien pega el bingo puede ser un delegado).
  const misCartonesIdSet = useMemo(() => new Set(misCartones.map((c) => c.id)), [misCartones]);

  // Cola de ventanas "¡BINGO!" pendientes de cerrar. Es un array (no un solo
  // objeto) porque puede haber más de un ganador casi al mismo tiempo —ya sea
  // el propio jugador ganando en 2+ cartones, o 2+ jugadores distintos
  // pegando bingo en la misma figura— y cada uno necesita su propia ventana
  // con su propia info, ninguna debe taparse ni perderse.
  const [ganadoresInfo, setGanadoresInfo] = useState([]);
  const [misGanadas, setMisGanadas] = useState([]); // historial persistente de figuras que ya gané en este sorteo
  const [figurasAbiertas, setFigurasAbiertas] = useState(new Set());
  function toggleFiguraAbierta(patron) {
    setFigurasAbiertas((prev) => {
      const next = new Set(prev);
      if (next.has(patron)) next.delete(patron); else next.add(patron);
      return next;
    });
  }
  const [marcarError, setMarcarError] = useState('');
  const [invalidoMsg, setInvalidoMsg] = useState('');
  const [cercaToasts, setCercaToasts] = useState([]); // avisos "te falta el N" apilados — uno por cada cartón/figura que entra cerca de ganar, no solo el primero
  const [marcarEnCarton, setMarcarEnCarton] = useState(true); // permite tocar los números directo en el cartón
  const cercaPrevRef = useRef(new Set());
  const misCartonesRef = useRef([]);
  useEffect(() => { misCartonesRef.current = misCartones; }, [misCartones]);

  // --- "Jugar por otra persona": buscar a alguien (nombre/WhatsApp) dentro
  // del mismo sorteo, ver sus cartas y elegir cuáles tomar para marcarlas en
  // esta sala. No cambia el dueño (owner_id) ni a quién le toca el premio.
  const [delegarAbierto, setDelegarAbierto] = useState(false);
  const [delegarQuery, setDelegarQuery] = useState('');
  const [delegarResultados, setDelegarResultados] = useState([]);
  const [delegarBuscando, setDelegarBuscando] = useState(false);
  const [delegarJugador, setDelegarJugador] = useState(null);
  const [delegarGrupos, setDelegarGrupos] = useState([]);
  const [delegarSeleccion, setDelegarSeleccion] = useState(new Set());
  const [delegarError, setDelegarError] = useState('');
  const [delegarGuardando, setDelegarGuardando] = useState(false);
  // Solicitudes de "jugar por otra persona" que otros me mandaron a MÍ (soy
  // el dueño de esas cartas) y todavía no respondí -- ver
  // solicitud-delegacion/solicitud-delegacion-resuelta más abajo.
  const [solicitudesRecibidas, setSolicitudesRecibidas] = useState([]);
  const [solicitudMsg, setSolicitudMsg] = useState('');

  function abrirDelegar() {
    setDelegarAbierto(true);
    setDelegarQuery('');
    setDelegarResultados([]);
    setDelegarJugador(null);
    setDelegarGrupos([]);
    setDelegarSeleccion(new Set());
    setDelegarError('');
  }

  // El sistema solo admite un sorteo activo a la vez -- si el jugador todavía
  // no compró/tomó ninguna carta propia, juegoSorteoId está vacío, pero igual
  // puede buscar y tomar cartas de otro (el único caso real posible es
  // alguien que entra SOLO a jugar por otro, sin cartas propias).
  const delegarSorteoId = juegoSorteoId || (sorteosActivos.find((x) => x.sala_activa !== 0) || sorteosActivos[0])?.id || null;

  async function buscarParaDelegar(q) {
    setDelegarQuery(q);
    if (!q.trim() || !delegarSorteoId) { setDelegarResultados([]); return; }
    setDelegarBuscando(true);
    try {
      const d = await apiFetch(`/cartones/buscar-jugador?sorteo_id=${delegarSorteoId}&q=${encodeURIComponent(q.trim())}`);
      setDelegarResultados(d.jugadores);
    } catch (e) { /* la búsqueda falla en silencio, no interrumpe al jugador */ }
    finally { setDelegarBuscando(false); }
  }

  async function elegirJugadorDelegar(j) {
    setDelegarJugador(j);
    setDelegarError('');
    try {
      const d = await apiFetch(`/cartones/de-jugador/${j.id}?sorteo_id=${delegarSorteoId}`);
      setDelegarGrupos(d.grupos);
      setDelegarSeleccion(new Set(d.grupos.filter((g) => g.delegadoSoyYo).map((g) => g.grupo)));
    } catch (e) { setDelegarError(e.message); }
  }

  function toggleDelegarGrupo(g) {
    if (g.delegadoId && !g.delegadoSoyYo) return; // ya la está jugando otra persona
    if (g.solicitudPendiente) return; // ya le pedí esta, esperando que responda
    setDelegarSeleccion((prev) => {
      const next = new Set(prev);
      next.has(g.grupo) ? next.delete(g.grupo) : next.add(g.grupo);
      return next;
    });
  }

  // Ya no da acceso directo: manda una solicitud y espera a que el dueño real
  // de esas cartas la apruebe (ver solicitud-delegacion-resuelta más abajo,
  // que avisa cuando responda).
  async function confirmarDelegar() {
    if (!delegarJugador || !delegarSeleccion.size) return;
    setDelegarGuardando(true);
    setDelegarError('');
    try {
      const d = await apiFetch('/cartones/delegar', {
        method: 'POST',
        body: JSON.stringify({ sorteo_id: delegarSorteoId, jugador_id: delegarJugador.id, grupos: [...delegarSeleccion] }),
      });
      if (d.yaTomadas && d.yaTomadas.length) {
        setDelegarError(`Alguien más ya está jugando: ${d.yaTomadas.map((x) => `Carta ${x.grupo} (${x.nombre})`).join(', ')}`);
      }
      if (d.solicitadas && d.solicitadas.length) {
        setDelegarAbierto(false);
        setSolicitudMsg(`⏳ Le pediste permiso a ${delegarJugador.nombre} para jugar Carta ${d.solicitadas.join(', ')}. Te avisamos cuando responda.`);
        setTimeout(() => setSolicitudMsg(''), 6000);
      }
    } catch (e) { setDelegarError(e.message); }
    finally { setDelegarGuardando(false); }
  }

  async function soltarCarta(duenoId, grupo) {
    try {
      await apiFetch('/cartones/delegar', { method: 'DELETE', body: JSON.stringify({ sorteo_id: juegoSorteoId, jugador_id: duenoId, grupos: [grupo] }) });
      cargarMisCartonesJuego();
    } catch (e) { setMarcarError(e.message); }
  }

  // Solicitudes de otros para jugar MIS cartas, pendientes de mi respuesta.
  async function cargarSolicitudesDelegacion() {
    if (!juegoSorteoId) return;
    try {
      const d = await apiFetch(`/cartones/solicitudes-delegacion?sorteo_id=${juegoSorteoId}`);
      setSolicitudesRecibidas(d.solicitudes);
    } catch (e) { /* red de seguridad silenciosa, como el resto de las cargas periódicas */ }
  }

  async function responderSolicitud(id, aprobar) {
    setSolicitudesRecibidas((prev) => prev.filter((s) => s.id !== id)); // optimista
    try {
      await apiFetch(`/cartones/solicitudes-delegacion/${id}`, { method: 'PUT', body: JSON.stringify({ aprobar }) });
    } catch (e) {
      setMarcarError(e.message);
      cargarSolicitudesDelegacion(); // se equivocó al quitarla optimistamente, la vuelve a traer
    }
  }
  // Figuras cuyo ganador ya se notificó (por socket o por sondeo/reconexión),
  // para no mostrar la misma ventana de "¡BINGO!" dos veces. Se reinician al
  // cambiar de sorteo. primeraCargaSorteoRef evita reabrir wins ya viejos
  // justo al entrar/reconectar a un sorteo que ya tenía figuras ganadas.
  const ganadasNotificadasRef = useRef(new Set());
  const primeraCargaSorteoRef = useRef(true);

  function loadActivos() {
    apiFetch('/sorteos/patrones').then((d) => setPatrones(d.patrones));
    apiFetch('/sorteos/activos').then((d) => { setSorteosActivos(d.sorteos); setSorteosCargados(true); });
  }
  useEffect(loadActivos, []);

  // Sincronización absoluta: si se crea/edita/elimina un sorteo o cambia de estatus
  // (en cualquier navegador), esta lista se refresca sola, sin recargar la página.
  useEffect(() => {
    socket.on('sorteos-cambio', loadActivos);
    return () => socket.off('sorteos-cambio', loadActivos);
  }, []);

  // Sorteos donde el jugador tiene cartones -- propios o delegados por otro
  // (para el selector de la sala de juego). Se reusa tanto al comprar como al
  // tomar la primera carta de otra persona sin haber comprado nada propio
  // todavía (ver confirmarDelegar) -- si no, la sala de juego nunca se abría
  // para alguien que solo entra a jugar por otro.
  function cargarMisSorteos() {
    apiFetch('/cartones/mias').then((d) => {
      const ids = [...new Set(d.cartones.map((c) => c.sorteo_id))];
      setMisSorteos(ids);
      setProximos(d.proximos || []);
      if (ids.length) setJuegoSorteoId((prev) => (prev && ids.includes(prev) ? prev : ids[ids.length - 1]));
      else if ((d.proximos || []).length) { setJuegoSorteoId(null); setMisCartones([]); }
    });
  }
  useEffect(cargarMisSorteos, [comprado]);

  // Las cartas las asigna el admin mientras el jugador ya está dentro: se
  // vuelve a pedir la lista cada 15 s, al volver a la pestaña y cuando el
  // servidor avisa un cambio, para que le aparezcan solas.
  useEffect(() => {
    const refrescar = () => {
      cargarMisSorteos();
      if (juegoSorteoId) apiFetch('/cartones/mias?sorteo_id=' + juegoSorteoId).then((dd) => setMisCartones(dd.cartones)).catch(() => {});
    };
    const t = setInterval(() => { if (!document.hidden) refrescar(); }, 15000);
    const alVolver = () => { if (!document.hidden) refrescar(); };
    document.addEventListener('visibilitychange', alVolver);
    const refrescarSeguido = conPausa(refrescar, 2500); // cada bolilla avisa a todos: se junta en una sola recarga
    socket.on('cartones-vendidos', refrescar);
    socket.on('cartones-actualizados', refrescarSeguido);
    socket.on('sorteos-cambio', refrescar);
    return () => {
      clearInterval(t);
      refrescarSeguido.cancel();
      document.removeEventListener('visibilitychange', alVolver);
      socket.off('cartones-vendidos', refrescar);
      socket.off('cartones-actualizados', refrescarSeguido);
      socket.off('sorteos-cambio', refrescar);
    };
  }, [juegoSorteoId]);

  function loadGrid(id) {
    apiFetch('/cartones/disponibles/' + id).then((d) => setCartonesGrid(d.cartones));
  }

  function seleccionarSorteo(id) {
    setSelectedSorteoId(id);
    setSeleccionados(new Set());
    setError('');
    loadGrid(id);
  }

  // Si el sorteo que tenía elegido ya no está entre los activos (el admin lo
  // finalizó/eliminó mientras el jugador seguía logueado), se limpia la
  // selección para que el siguiente bloque vuelva a resolverla — sin esto, la
  // pantalla de "Elige tus cartones" se quedaba pegada mostrando el sorteo viejo.
  useEffect(() => {
    if (selectedSorteoId != null && !sorteosActivos.some((s) => s.id === selectedSorteoId)) {
      setSelectedSorteoId(null);
      setCartonesGrid([]);
      setSeleccionados(new Set());
    }
  }, [sorteosActivos]);

  // Con un solo sorteo activo no hace falta que el jugador elija nada, se
  // selecciona solo (como siempre). Con varios activos en simultáneo, se deja
  // `selectedSorteoId` en null a propósito -- el render de más abajo muestra
  // un selector para que el jugador elija a cuál entrar a comprar.
  // Para COMPRAR solo se muestran los sorteos con ventas abiertas (el que se está jugando ahora ya no vende).
  const sorteosCompra = (() => {
    const enVenta = sorteosActivos.filter((x) => x.estatus === 'activo' && x.ventas_habilitadas);
    return enVenta.length ? enVenta : sorteosActivos;
  })();
  useEffect(() => {
    if (sorteosCompra.length === 1 && selectedSorteoId == null) {
      seleccionarSorteo(sorteosCompra[0].id);
    }
  }, [sorteosActivos, selectedSorteoId]);

  // Los cartones de un mismo `grupo` (combo) siempre se seleccionan/compran juntos.
  // Con "1 Cartón" cada grupo tiene un solo cartón, así que se comporta igual que antes.
  const gruposMap = useMemo(() => {
    const m = new Map();
    cartonesGrid.forEach((c) => {
      if (!m.has(c.grupo)) m.set(c.grupo, []);
      m.get(c.grupo).push(c);
    });
    return m;
  }, [cartonesGrid]);

  function toggleNumero(c) {
    const cards = gruposMap.get(c.grupo) || [c];
    if (cards.some((x) => x.estado !== 'disponible')) return;
    const s = new Set(seleccionados);
    const yaElegido = cards.every((x) => s.has(x.numero));
    // Sin cantidad previa: el jugador elige directo los cartones que quiera.
    cards.forEach((x) => (yaElegido ? s.delete(x.numero) : s.add(x.numero)));
    setSeleccionados(s);
  }

  function elegirAzar() {
    const gruposLibres = [...gruposMap.values()].filter(
      (cards) => cards.every((c) => c.estado === 'disponible') && !cards.some((c) => seleccionados.has(c.numero))
    );
    // Cada toque de "al azar" agrega UNO más (sin cantidad previa).
    const n = Math.min(1, gruposLibres.length);
    const shuffled = [...gruposLibres].sort(() => Math.random() - 0.5).slice(0, n).flat();
    const s = new Set(seleccionados);
    shuffled.forEach((c) => s.add(c.numero));
    setSeleccionados(s);
  }

  async function confirmarCompra() {
    if (!seleccionados.size) return;
    setError('');
    setComprando(true);
    try {
      const d = await apiFetch('/ventas/comprar', { method: 'POST', body: JSON.stringify({ sorteo_id: selectedSorteoId, numeros: [...seleccionados] }) });
      const grupos = [...new Set(d.cartonesNumeros.map((n) => cartonesGrid.find((c) => c.numero === n)?.grupo).filter((g) => g != null))];
      setSeleccionados(new Set());
      loadGrid(selectedSorteoId);
      // Si el sorteo que compra todavía no está activado en la sala de juego (se juega más adelante), sus cartas no se
      // mezclan con las del sorteo actual: quedan en el aviso «próximo sorteo» hasta que el administrador lo active.
      const enSala = sorteoSel ? sorteoSel.sala_activa !== 0 : true;
      if (enSala) {
        setMisSorteos((prev) => (prev.includes(selectedSorteoId) ? prev : [...prev, selectedSorteoId]));
        setJuegoSorteoId(selectedSorteoId);
      }
      setPagoVenta({ id: d.ventaId, monto: d.monto, cartas: sorteoSel?.tipo_venta > 1 ? grupos : d.cartonesNumeros, segRestantes: (d.minutos || 5) * 60, piePagina: sorteoSel?.pie_pagina || '', sumada: !!d.sumada, previas: d.cartasPrevias || [], nuevas: d.cartasNuevas || [], montoPrevio: d.montoPrevio, montoNuevo: d.montoNuevo });
      // Refresca "Mis Cartones" de una vez: si ya estabas jugando este mismo sorteo,
      // juegoSorteoId no cambia de valor y el efecto que depende de él no se vuelve a disparar.
      if (enSala) apiFetch('/cartones/mias?sorteo_id=' + selectedSorteoId).then((dd) => setMisCartones(dd.cartones));
      else cargarMisSorteos();
      setComprado((c) => c + 1);
    } catch (e) { setError(e.message); }
    finally { setComprando(false); }
  }

  const sorteoSel = sorteosActivos.find((s) => s.id === selectedSorteoId) || null;
  // Se cuenta por Carta (grupo), no por cartón físico: un combo x4 vendido
  // son 4 filas en cartonesGrid pero es UNA sola carta para el jugador — sin
  // esto, "Cartones totales"/"Ocupados" mostraba 4x lo que realmente hay a
  // la venta. En venta individual (sin combo) grupo === numero, así que da
  // el mismo resultado que antes.
  const ocupadosCount = [...gruposMap.values()].filter((cards) => cards.some((c) => c.estado !== 'disponible')).length;
  const gruposSeleccionados = new Set(cartonesGrid.filter((c) => seleccionados.has(c.numero)).map((c) => c.grupo));
  const montoAPagar = sorteoSel ? +(sorteoSel.costo * gruposSeleccionados.size).toFixed(2) : 0;

  // --- Sala de juego en vivo ---
  // Respaldo ante desconexiones de WebSocket (celular con pantalla
  // bloqueada, cambio de red, app en segundo plano): si el evento de socket
  // 'bingo-ganador' se pierde, esta misma función lo detecta solita la
  // próxima vez que se llama (reconexión o sondeo periódico) comparando
  // contra las figuras que ya se habían notificado, y reconstruye la
  // ventana de "¡BINGO!" completa a partir de la respuesta del servidor.
  function manejarNumerosExtraidos(sorteoObj, numerosNuevos) {
    if (!Array.isArray(numerosNuevos)) return;
    if (numerosHabladosRef.current == null) {
      numerosHabladosRef.current = numerosNuevos.length;
    } else if (numerosNuevos.length > numerosHabladosRef.current) {
      if (sorteoObj && sorteoObj.vozAnuncianteActiva && vozActivaRef.current) {
        const ultimoNum = numerosNuevos[numerosNuevos.length - 1];
        const slotAnimo = (user && user.nombre) ? siguienteSlotAnimoCartonLleno(sorteoObj, numerosNuevos.length) : 0;
        const onStart = () => duckMusicaRef.current();
        const onEnd = () => unduckMusicaRef.current();
        const onEndBola = slotAnimo
          ? () => setTimeout(() => reproducirAnimoCartonLleno(user.nombre, slotAnimo, { onStart, onEnd }), 250)
          : onEnd;
        anunciarNumero(ultimoNum, { onStart, onEnd: onEndBola, totalCantados: numerosNuevos.length });
      }
      numerosHabladosRef.current = numerosNuevos.length;
    } else if (numerosNuevos.length < numerosHabladosRef.current) {
      numerosHabladosRef.current = numerosNuevos.length; // sorteo reiniciado, no hay nada nuevo que anunciar
    }
  }

  function cargarSorteoJuego() {
    apiFetch('/sorteos/' + juegoSorteoId)
      .then((d) => {
        setSorteoJuego(d.sorteo);
        // Anuncio por voz de los números nuevos desde la última carga -- ver
        // anunciarNumero() y el comentario de numerosHabladosRef más arriba.
        // Se compara por longitud (no por contenido) porque numerosExtraidos
        // solo crece o se resetea entero (reinicio de sorteo), nunca se
        // reordena ni se saca un número suelto del medio.
        manejarNumerosExtraidos(d.sorteo, d.sorteo.numerosExtraidos || []);
        // Una figura puede tener varios ganadores (bingo "corrido"): se
        // recorren TODOS, no solo el primero, para que ninguno se quede sin
        // avisar — dedup por ganadorId, no por patron.
        let huboGanadorPropio = false;
        (d.sorteo.figuras || []).forEach((f) => {
          (f.ganadores || []).forEach((g) => {
            if (ganadasNotificadasRef.current.has(g.ganadorId)) return;
            ganadasNotificadasRef.current.add(g.ganadorId);
            if (g.jugadorId === user.id) huboGanadorPropio = true;
            if (g.jugadorId !== user.id && !misCartonesRef.current.some((c) => c.id === g.cartonId)) return; // solo se avisa el bingo propio
            if (primeraCargaSorteoRef.current) return; // no reabrir la ventana de "¡Ganaste!" de wins ya vistos al entrar/reconectar
            setGanadoresInfo((prev) => [...prev, {
              ganadorId: g.ganadorId,
              sorteoId: d.sorteo.id,
              usuario: g.jugador,
              usuarioId: g.jugadorId,
              cartonId: g.cartonId,
              cartonNumero: g.cartonNumero,
              grupo: g.grupo,
              letra: g.letra,
              color: g.color,
              grid: g.grid,
              marcados: g.marcados,
              patron: f.patron,
              premio: g.premio,
            }]);
          });
        });
        if (huboGanadorPropio) cargarMisGanadas();
        primeraCargaSorteoRef.current = false;
      })
      .catch((e) => {
        // Solo un 404 real significa "el sorteo ya no existe" (el admin lo
        // eliminó) — cualquier otro fallo (sin conexión un instante porque
        // el celular se bloqueó, cambió de red, volvió de segundo plano,
        // timeout, error 500, etc.) NO debe borrar los cartones del
        // jugador ni el sorteo de su lista: antes cualquier error acá
        // limpiaba todo igual, y el jugador veía "no tienes cartones" hasta
        // que refrescaba la página a mano — los cartones seguían existiendo
        // todo el tiempo, solo se había perdido el fetch de turno.
        if (e && e.status !== 404) return;
        setSorteoJuego(null);
        setMisCartones([]);
        setMisSorteos((prev) => {
          const restantes = prev.filter((id) => id !== juegoSorteoId);
          setJuegoSorteoId(restantes.length ? restantes[restantes.length - 1] : null);
          return restantes;
        });
      });
  }

  function cargarMisCartonesJuego() {
    if (!juegoSorteoId) return;
    apiFetch('/cartones/mias?sorteo_id=' + juegoSorteoId).then((d) => setMisCartones(d.cartones));
  }

  function cargarMisGanadas() {
    if (!juegoSorteoId) return;
    apiFetch('/cartones/mis-ganadores/' + juegoSorteoId).then((d) => setMisGanadas(d.ganadores));
  }

  useEffect(() => {
    if (!juegoSorteoId) return;
    ganadasNotificadasRef.current = new Set();
    primeraCargaSorteoRef.current = true;
    numerosHabladosRef.current = null;
    setMarcadosGlobal(new Set());
    cargarTablero();
    cargarMisCartonesJuego();
    cargarSorteoJuego();
    cargarMisGanadas();
    cargarSolicitudesDelegacion();
    socket.emit('join-sorteo', { sorteoId: juegoSorteoId });
    const onGanador = (p) => {
      if (p.sorteoId != juegoSorteoId) return;
      if (!ganadasNotificadasRef.current.has(p.ganadorId)) {
        ganadasNotificadasRef.current.add(p.ganadorId);
        // Solo se avisa el bingo PROPIO (o de cartas que juego por otra persona); el de los demás no se anuncia.
        if (p.usuarioId === user.id || misCartonesRef.current.some((c) => c.id === p.cartonId)) {
          setGanadoresInfo((prev) => [...prev, p]);
          reproducirSonido('fanfarria', soundConfig.fanfarria);
          cargarMisGanadas();
        }
      }
      cargarSorteoJuego();
      cargarMisCartonesJuego();
    };
    // Respaldo ante desconexiones de WebSocket (muy común en celulares: se
    // pierde la conexión al bloquear la pantalla, cambiar de red o mandar la
    // app a segundo plano). Al reconectar, y también por sondeo periódico
    // como red de seguridad extra, se vuelve a pedir el estado real del
    // sorteo — así ningún "¡BINGO!" ni cartón se queda sin actualizar solo
    // porque el evento en vivo no llegó.
    const onConnect = () => { cargarSorteoJuego(); cargarMisCartonesJuego(); cargarSolicitudesDelegacion(); };
    socket.on('connect', onConnect);
    // Tercera red de seguridad: si el celular vuelve a primer plano (se
    // desbloquea, se vuelve a la pestaña) y los temporizadores en segundo
    // plano estaban pausados, refresca de inmediato.
    const onVisible = () => { if (document.visibilityState === 'visible') onConnect(); };
    document.addEventListener('visibilitychange', onVisible);
    const pollInterval = setInterval(onConnect, 6000);
    const onOtro = (p) => { if (p.sorteoId == juegoSorteoId) cargarSorteoJuego(); };
    // Cuando el servidor avisa por WebSocket que salió una bolilla y ya trae
    // numerosExtraidos en el payload, actualizamos la pantalla y anunciamos
    // la voz AL INSTANTE sin esperar el viaje HTTP de cargarSorteoJuego().
    const onNumerosCantados = (p) => {
      if (p.sorteoId != juegoSorteoId) return;
      if (Array.isArray(p.numerosExtraidos)) {
        const sActual = sorteoJuegoRef.current;
        if (sActual) {
          const sActualizado = { ...sActual, numerosExtraidos: p.numerosExtraidos };
          sorteoJuegoRef.current = sActualizado;
          setSorteoJuego(sActualizado);
          manejarNumerosExtraidos(sActualizado, p.numerosExtraidos);
        }
      }
      cargarSorteoJuego();
    };
    // Con el marcado automático el servidor también marca el panel de apoyo 1-75: se recarga junto con los cartones.
    const onCartones = (p) => { if (p.sorteoId == juegoSorteoId) { cargarMisCartonesJuego(); cargarTablero(); } };
    // El reinicio también borra el panel de apoyo del jugador en el
    // servidor (tablero_marcas) — hay que recargarlo, si no se quedaría
    // mostrando marcados viejos de la ronda anterior.
    const onReiniciado = (p) => {
      if (p.sorteoId != juegoSorteoId) return;
      cargarMisCartonesJuego();
      cargarTablero();
    };
    // Sin sorteoId propio en el payload: puede ser justo el sorteo que estoy
    // viendo el que se borró o cambió, así que reviso igual.
    const onSorteosCambio = () => cargarSorteoJuego();
    // Alguien pidió jugar MIS cartas -- si soy yo el dueño destinatario,
    // recargo la lista de solicitudes pendientes (trae la nueva con nombre y
    // grupos ya resueltos, más simple que armar el objeto acá del payload).
    const onSolicitud = (p) => {
      if (p.sorteoId != juegoSorteoId || p.propietarioId !== user.id) return;
      reproducirBeep();
      cargarSolicitudesDelegacion();
    };
    // El dueño de unas cartas que YO pedí ya respondió -- si aprobó, mis
    // cartones aparecen recargando "Mis Cartones"; si rechazó, solo aviso.
    const onSolicitudResuelta = (p) => {
      if (p.sorteoId != juegoSorteoId || p.solicitanteId !== user.id) return;
      if (p.aprobado) {
        setSolicitudMsg(`✅ ${p.propietarioNombre} aceptó que juegues Carta ${p.grupos.join(', ')}.`);
        cargarMisCartonesJuego();
      } else {
        setSolicitudMsg(`❌ ${p.propietarioNombre} rechazó tu solicitud.`);
      }
      setTimeout(() => setSolicitudMsg(''), 6000);
    };
    socket.on('bingo-ganador', onGanador);
    const onGanadorRevertido = (p) => {
      if (p.sorteoId != juegoSorteoId) return;
      setGanadoresInfo((prev) => prev.filter((x) => x.ganadorId !== p.ganadorId));
      ganadasNotificadasRef.current.delete(p.ganadorId);
      if (p.jugadorId === user.id) { setInvalidoMsg('El administrador revirtió tu BINGO: la figura sigue en juego.'); setTimeout(() => setInvalidoMsg(''), 8000); cargarMisGanadas(); }
      cargarSorteoJuego();
    };
    socket.on('ganador-revertido', onGanadorRevertido);
    socket.on('sorteo-reiniciado', onReiniciado);
    socket.on('sorteo-iniciado', onOtro);
    socket.on('sorteo-finalizado', onOtro);
    socket.on('cartones-vendidos', onCartones);
    socket.on('cartones-actualizados', onCartones);
    socket.on('numeros-cantados', onNumerosCantados);
    socket.on('sorteos-cambio', onSorteosCambio);
    socket.on('solicitud-delegacion', onSolicitud);
    socket.on('solicitud-delegacion-resuelta', onSolicitudResuelta);
    return () => {
      socket.emit('leave-sorteo', { sorteoId: juegoSorteoId });
      socket.off('bingo-ganador', onGanador);
      socket.off('ganador-revertido', onGanadorRevertido);
      socket.off('sorteos-cambio', onSorteosCambio);
      socket.off('sorteo-reiniciado', onReiniciado);
      socket.off('sorteo-iniciado', onOtro);
      socket.off('sorteo-finalizado', onOtro);
      socket.off('cartones-vendidos', onCartones);
      socket.off('cartones-actualizados', onCartones);
      socket.off('numeros-cantados', onNumerosCantados);
      socket.off('solicitud-delegacion', onSolicitud);
      socket.off('solicitud-delegacion-resuelta', onSolicitudResuelta);
      socket.off('connect', onConnect);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(pollInterval);
    };
  }, [juegoSorteoId]);

  // Pita y muestra un aviso apenas un cartón entra "cerca de ganar" (no en
  // cada re-render/recarga si ese estado ya se había mostrado antes). Si
  // varios cartones (o varias figuras) entran cerca de ganar a la vez, cada
  // uno se apila con su propio aviso — antes solo se mostraba el primero y
  // los demás se perdían en silencio.
  useEffect(() => {
    const actuales = new Set();
    const nuevos = [];
    misCartones.forEach((c) => (c.cercaDeGanar || []).forEach((f) => f.numeros.forEach((n) => {
      const key = `${c.id}:${f.patron}:${n}`;
      actuales.add(key);
      if (!cercaPrevRef.current.has(key)) nuevos.push({ carton: c, label: f.label, numero: n, key });
    })));
    if (nuevos.length) {
      reproducirSonido('alerta', soundConfig.alerta);
      // Persistente: no se autodescarta con un timeout — el jugador lo cierra
      // a mano con la "✕" cuando quiere, así no se pierde de vista antes de
      // marcar el número.
      const toasts = nuevos.map((item) => {
        const etiquetaCarton = sorteoJuego?.tipo_venta > 1 && item.carton.grupo != null
          ? `Carta ${item.carton.grupo}${item.carton.letra ? ` · Cartón ${item.carton.letra}` : ''}`
          : `#${item.carton.numero}`;
        return { id: item.key, texto: `Te falta el ${item.numero} para ${item.label} (${etiquetaCarton})` };
      });
      setCercaToasts((prev) => [...prev, ...toasts]);
    }
    // Si el número ya se marcó (o el cartón dejó de estar cerca de ganar por
    // cualquier otro motivo), su aviso ya no tiene sentido y se retira solo
    // — la persistencia es para que no desaparezca por tiempo mientras sigue
    // pendiente, no para dejarlo pegado después de resuelto.
    setCercaToasts((prev) => prev.filter((t) => actuales.has(t.id)));
    cercaPrevRef.current = actuales;
  }, [misCartones, sorteoJuego]);

  // Mientras el jugador está eligiendo cartones para comprar, si alguien más
  // (u otra pestaña propia) compra del mismo sorteo, la cuadrícula se refresca sola.
  useEffect(() => {
    if (!selectedSorteoId) return;
    socket.emit('join-sorteo', { sorteoId: selectedSorteoId });
    const onCartones = (p) => { if (p.sorteoId == selectedSorteoId) loadGrid(selectedSorteoId); };
    socket.on('cartones-vendidos', onCartones);
    socket.on('cartones-actualizados', onCartones);
    return () => {
      socket.emit('leave-sorteo', { sorteoId: selectedSorteoId });
      socket.off('cartones-vendidos', onCartones);
      socket.off('cartones-actualizados', onCartones);
    };
  }, [selectedSorteoId]);

  // Monto que el jugador todavía debe por este sorteo: conjuntos comprados que
  // aún no fueron marcados como pagados por el admin.
  const montoPendiente = useMemo(() => {
    if (!sorteoJuego) return 0;
    const conjuntosPendientes = new Set();
    misCartones.forEach((c) => { if (c.estado === 'vendido') conjuntosPendientes.add(c.grupo); });
    return +(conjuntosPendientes.size * sorteoJuego.costo).toFixed(2);
  }, [misCartones, sorteoJuego]);

  const enJuego = sorteoJuego?.estatus === 'en_juego';

  // Unión de números marcados entre todos mis cartones del sorteo — solo para
  // resaltar el tablero de apoyo 1-75 (cada cartón conserva su propio marcado).
  // Marcado del panel de apoyo 1-75: viene del servidor (tabla
  // tablero_marcas), NO se calcula a partir de misCartones — antes un
  // número solo se resaltaba acá si estaba en al menos un cartón propio; el
  // jugador quiere poder marcar cualquier número (para llevar la cuenta de
  // lo cantado) aunque no lo tenga en ningún cartón.
  const [marcadosGlobal, setMarcadosGlobal] = useState(new Set());
  function cargarTablero() {
    if (!juegoSorteoId) return;
    apiFetch('/cartones/tablero/' + juegoSorteoId).then((d) => setMarcadosGlobal(new Set(d.marcados))).catch(() => {});
  }

  // Unión de números que a ALGÚN cartón mío le falta para bingo — resalta con
  // animación esos números en el tablero de apoyo 1-75, no solo la celda
  // dentro del cartón, para que sea obvio qué número hay que estar pendiente.
  const cercaGlobal = useMemo(() => {
    const s = new Set();
    misCartones.forEach((c) => (c.cercaDeGanar || []).forEach((f) => f.numeros.forEach((n) => s.add(n))));
    return s;
  }, [misCartones]);

  // Tocar un número directo sobre un cartón propio también lo marca/desmarca
  // en TODOS los demás cartones propios de este sorteo que lo contengan (no
  // solo en el que tocaste) — mismo comportamiento que tocar el tablero de
  // apoyo 1-75, así nunca queda un cartón hermano desincronizado.
  async function marcarNumeroCarton(cartonId, numero) {
    return marcarNumeroGlobal(numero);
  }

  // Tocar un número en el tablero de apoyo 1-75 (o directo en un cartón): lo
  // marca/desmarca en todos mis cartones de este sorteo que lo contengan, de una vez.
  async function marcarNumeroGlobal(numero) {
    setMarcarError('');
    try {
      const d = await apiFetch('/cartones/marcar-numero', { method: 'PUT', body: JSON.stringify({ sorteo_id: juegoSorteoId, numero }) });
      // El panel de apoyo se marca siempre con la respuesta del servidor,
      // tenga o no tenga el número algún cartón propio — antes esto se
      // derivaba únicamente de los cartones, así que un número sin cartón
      // nunca se resaltaba en el panel.
      setMarcadosGlobal(new Set(d.tableroMarcados));
      setMisCartones((prev) => prev.map((c) => {
        const upd = d.cartones.find((x) => x.id === c.id);
        return upd ? { ...c, marcados: upd.marcados, cercaDeGanar: upd.cercaDeGanar } : c;
      }));
      // Completó la figura, pero ya no con la última bola: ese bingo no vale.
      if (d.bingoTardio && d.bingoTardio.length) {
        setInvalidoMsg(`⏱️ Completaste ${d.bingoTardio.join(', ')} pero ya salió otra bola después: el bingo solo vale con la ÚLTIMA bola cantada. ¡Sigue jugando!`);
        setTimeout(() => setInvalidoMsg(''), 9000);
      }
    } catch (e) { setMarcarError(e.message); }
  }

  // Grilla de "Mis Cartones" (agrupada por carta), reutilizada por las 2
  // vistas de la sala de juego (lado a lado / apilado) para no duplicar esta
  // lógica — solo cambia el `compact` que reciben ComboCard/MiniCard.
  function misCartonesGrid(compact) {
    const handleClick = enJuego && marcarEnCarton ? (carton, n) => marcarNumeroCarton(carton.id, n) : undefined;
    function renderCarta(grupo, cards) {
      return cards.length > 1 ? (
        <ComboCard
          key={grupo}
          grupo={grupo}
          color={cards[0].color}
          cartones={cards}
          onCellClick={handleClick}
          showCercaDeGanar
          respetarBloqueo
          compact={compact}
        />
      ) : (
        <MiniCard
          key={grupo}
          carton={cards[0]}
          showCercaDeGanar
          respetarBloqueo
          onCellClick={handleClick ? (n) => handleClick(cards[0], n) : undefined}
          compact={compact}
          numerosGrandes
        />
      );
    }
    const propias = misCartones.filter((c) => c.propio);
    const delegadas = misCartones.filter((c) => !c.propio);
    const gruposPropios = [...new Map(propias.map((c) => [c.grupo, c])).keys()];
    const gruposDelegados = [...new Map(delegadas.map((c) => [c.grupo, c])).keys()];
    return (
      <>
        {gruposPropios.map((grupo) => {
          const cards = propias.filter((c) => c.grupo === grupo);
          return (
            <div key={'propia-' + grupo} className="space-y-1">
              {/* Alguien más está jugando esta carta MÍA por mí (yo la delegué) */}
              {cards[0].jugadoPorNombre && (
                <div className="text-[11px] text-amber-300">🎭 La está jugando: <b>{cards[0].jugadoPorNombre}</b></div>
              )}
              {renderCarta(grupo, cards)}
            </div>
          );
        })}
        {gruposDelegados.length > 0 && (
          <div className="col-span-full text-xs font-bold text-violet-300 uppercase tracking-wide pt-2 mt-1 border-t border-slate-700/50">
            🎭 Cartas que juego por otros
          </div>
        )}
        {gruposDelegados.map((grupo) => {
          const cards = delegadas.filter((c) => c.grupo === grupo);
          return (
            <div key={'delegada-' + grupo} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] text-violet-300">
                <span>De: <b>{cards[0].duenoNombre}</b></span>
                <button
                  type="button"
                  onClick={() => soltarCarta(cards[0].owner_id, grupo)}
                  className="text-slate-400 hover:text-red-300 underline shrink-0"
                >Soltar</button>
              </div>
              {renderCarta(grupo, cards)}
            </div>
          );
        })}
        {!misCartones.length && <span className="text-slate-500 text-sm">Aún no tienes cartones para este sorteo.</span>}
      </>
    );
  }

  const cartasPropias = useMemo(() => new Set(misCartones.filter((c) => c.propio).map((c) => c.grupo)).size, [misCartones]);
  const cartasPendientes = useMemo(() => new Set(misCartones.filter((c) => c.propio && c.estado === 'vendido').map((c) => c.grupo)).size, [misCartones]);
  useEffect(() => {
    if (onResumen) onResumen({ cartas: cartasPropias, pendientes: cartasPendientes });
  }, [cartasPropias, cartasPendientes]);
  // Cuando arranca el sorteo y ya tengo cartones, paso solo a "Mis cartones".
  const saltoAJugarRef = useRef(false);
  useEffect(() => {
    if (!saltoAJugarRef.current && sorteoJuego && sorteoJuego.estatus === 'en_juego' && cartasPropias > 0) {
      saltoAJugarRef.current = true;
      setVista('jugar');
    }
  }, [sorteoJuego, cartasPropias]);

  return (
    <div className="space-y-6">
      <RecordatorioPago />
      <PendientesPago refresco={comprado} onAbrir={setPagoVenta} onCambio={() => setComprado((c) => c + 1)} />
      <AvisosCompra onCambio={() => setComprado((c) => c + 1)} />
      {pagoVenta && (
        <PagoMovilModal
          venta={pagoVenta}
          onClose={() => setPagoVenta(null)}
          onEnviado={() => setComprado((c) => c + 1)}
          onCancelada={() => setComprado((c) => c + 1)}
          onVerCartones={() => { setPagoVenta(null); setVista('jugar'); window.scrollTo({ top: 0 }); }}
        />
      )}

      {delegarAbierto && (
        <Modal title="🎭 Jugar por otra persona" onClose={() => setDelegarAbierto(false)} wide>
          <div className="space-y-3">
            <p className="text-xs text-slate-400">
              Busca a alguien que ya tenga cartas en este sorteo (por su nombre o WhatsApp) y elige cuáles quieres jugarle. Le llega un aviso y tiene que autorizarlo antes de que aparezcan en tu sala — sus cartas siguen siendo de esa persona, el premio, si gana, es para ella.
            </p>
            <Input
              placeholder="Buscar por nombre o WhatsApp..."
              value={delegarQuery}
              onChange={(e) => buscarParaDelegar(e.target.value)}
              autoFocus
            />
            {!delegarJugador && (
              <div className="space-y-1 max-h-56 overflow-y-auto">
                {delegarBuscando && <div className="text-sm text-slate-500">Buscando...</div>}
                {!delegarBuscando && delegarQuery.trim() && !delegarResultados.length && (
                  <div className="text-sm text-slate-500">Nadie con cartas en este sorteo coincide con "{delegarQuery.trim()}".</div>
                )}
                {delegarResultados.map((j) => (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => elegirJugadorDelegar(j)}
                    className="w-full text-left bg-slate-800/60 hover:bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
                  >
                    <b className="text-slate-100">{j.nombre}</b> <span className="text-slate-400">· {j.whatsapp}</span>
                  </button>
                ))}
              </div>
            )}
            {delegarJugador && (
              <div className="space-y-3">
                <div className="flex items-center justify-between bg-slate-800/60 border border-slate-700 rounded-lg px-3 py-2">
                  <span className="text-sm">Cartas de <b className="text-slate-100">{delegarJugador.nombre}</b></span>
                  <button type="button" onClick={() => setDelegarJugador(null)} className="text-xs text-slate-400 hover:text-slate-200 underline">Cambiar</button>
                </div>
                {!delegarGrupos.length && <div className="text-sm text-slate-500">Esta persona no tiene cartas vendidas en este sorteo.</div>}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-3 max-h-96 overflow-y-auto">
                  {delegarGrupos.map((g) => {
                    const tomadaPorOtro = g.delegadoId && !g.delegadoSoyYo;
                    const bloqueada = tomadaPorOtro || g.solicitudPendiente;
                    const elegida = delegarSeleccion.has(g.grupo);
                    return (
                      <button
                        key={g.grupo}
                        type="button"
                        disabled={bloqueada}
                        onClick={() => toggleDelegarGrupo(g)}
                        className={`text-left rounded-xl border-2 p-1.5 transition ${
                          bloqueada ? 'border-slate-700 opacity-50 cursor-not-allowed' :
                          elegida ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-700 hover:border-violet-500/60'
                        }`}
                      >
                        <div className="text-[11px] font-semibold mb-1 flex items-center justify-between gap-1">
                          <span>Carta {g.grupo}</span>
                          {elegida && <span className="text-emerald-400">✓</span>}
                        </div>
                        {tomadaPorOtro && <div className="text-[10px] text-amber-300 mb-1">🎭 La juega: {g.delegadoNombre}</div>}
                        {!tomadaPorOtro && g.solicitudPendiente && <div className="text-[10px] text-violet-300 mb-1">⏳ Esperando autorización</div>}
                        <MiniCard carton={g.cartones[0]} compact />
                      </button>
                    );
                  })}
                </div>
                {delegarError && <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{delegarError}</div>}
                <Button disabled={!delegarSeleccion.size || delegarGuardando} onClick={confirmarDelegar} className="w-full">
                  {delegarGuardando ? 'Enviando...' : `Pedir ${delegarSeleccion.size || ''} carta(s) seleccionada(s)`}
                </Button>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Array, no un solo objeto: si el jugador (u otro) ganó en 2+ cartones
          casi al mismo tiempo, cada bingo tiene su propia ventana con su
          propia info — ninguno se tapa ni se pierde. */}
      {ganadoresInfo.map((g, i) => (
        <Modal
          key={g.ganadorId ?? i}
          title={ganadoresInfo.length > 1 ? `🎉 ¡BINGO! (${i + 1} de ${ganadoresInfo.length})` : '🎉 ¡BINGO!'}
          onClose={() => setGanadoresInfo((prev) => prev.filter((x) => x !== g))}
          centerTitle
        >
          <div className="text-center space-y-3">
            {(g.usuarioId === user.id || misCartonesIdSet.has(g.cartonId)) ? (
              <p className="text-xl text-emerald-300 font-black">¡Ganaste {money(g.premio)}! 🏆</p>
            ) : (
              <p className="text-lg text-slate-200">
                Bingo cantado por <b>{g.usuario}</b>{g.jugadoPorNombre && <> (JUGADO POR <b>{g.jugadoPorNombre}</b>)</>}. ¡Suerte en el próximo sorteo!
              </p>
            )}
            <p className="text-sm text-slate-400">
              {sorteoJuego?.tipo_venta > 1 && g.grupo ? <>Carta <b>{g.grupo}</b> · Cartón <b>{g.letra}</b></> : <>Cartón ganador #{g.cartonNumero}</>} · Figura: {patrones.find((p) => p.key === g.patron)?.label || g.patron}
            </p>
            {g.grid && (
              <div className="max-w-[300px] mx-auto">
                <MiniCard carton={{ grid: g.grid, marcados: g.marcados, color: g.color, numero: g.cartonNumero }} letra={sorteoJuego?.tipo_venta > 1 ? g.letra : undefined} numerosGanadores={g.numerosGanadores} legible />
              </div>
            )}
            <p className="text-sm font-black text-emerald-300 bg-emerald-500/10 border border-emerald-500/40 rounded-lg px-3 py-2">
              🎊 ¡Felicidades!
            </p>
            <div className="flex gap-2">
              <WhatsAppButton className="flex-1" />
              <Button variant="ghost" className="flex-1" onClick={() => setGanadoresInfo((prev) => prev.filter((x) => x !== g))}>Seguir jugando</Button>
            </div>
          </div>
        </Modal>
      ))}

      {/* Ya no se avisa a los jugadores que "alguien cantó BINGO": cada jugador solo ve su propio bingo. */}
      {invalidoMsg && (
        <div className="fixed bottom-4 right-4 z-40 max-w-xs w-full">
          <div className="pop-in bg-slate-800 border border-red-500/50 text-red-200 rounded-xl shadow-glow px-4 py-3 text-sm">
            ❌ {invalidoMsg}
          </div>
        </div>
      )}

      {solicitudMsg && (
        <div className="fixed bottom-4 right-4 z-40 max-w-xs w-full">
          <div className="pop-in bg-slate-800 border border-violet-500/50 text-violet-200 rounded-xl shadow-glow px-4 py-3 text-sm">
            {solicitudMsg}
          </div>
        </div>
      )}

      {cercaToasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-40 max-w-xs w-full space-y-2">
          {cercaToasts.map((t) => (
            <div key={t.id} className="pop-in bg-gradient-to-br from-amber-500 to-violet-600 text-white rounded-xl shadow-glow px-4 py-3 text-sm font-bold flex items-start gap-2">
              <span className="flex-1">🔥 {t.texto}</span>
              <button
                type="button"
                onClick={() => setCercaToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="shrink-0 text-white/80 hover:text-white leading-none text-base"
                title="Cerrar aviso"
              >✕</button>
            </div>
          ))}
        </div>
      )}

      {sorteosCargados && vista === 'comprar' && !sorteosActivos.length && (
        <AvisoSinCartones detalle="No hay ningún sorteo activo en este momento." />
      )}

      <div className={vista === 'comprar' ? 'space-y-4' : 'hidden'}>
        {/* Con más de un sorteo activo en simultáneo, no se puede autoseleccionar
            uno solo (ver el useEffect de arriba) -- el jugador elige a cuál
            entrar a comprar. Con uno solo, esta pantalla nunca se llega a ver. */}
        {sorteosCompra.length > 1 && !selectedSorteoId && (
          <div className="space-y-3">
            <h2 className="text-2xl font-black text-center text-white">🎟️ Elige un sorteo</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {sorteosCompra.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => seleccionarSorteo(s.id)}
                  className="text-left rounded-2xl border-2 border-bingopurple/60 hover:border-bingoaccent bg-slate-900/85 hover:bg-slate-800 transition p-4"
                >
                  <div className="font-black text-lg text-white">{s.nombre || `Sorteo #${s.id} · ${s.color}`}</div>
                  <div className="text-sm text-slate-300 mt-1">{s.fecha_hora?.replace('T', ' ')} · {s.tipo_venta === 1 ? '1 Cartón' : `Combo x${s.tipo_venta}`} · <b className="text-bingoaccent">{money(s.costo)}</b></div>
                </button>
              ))}
            </div>
          </div>
        )}

        {selectedSorteoId && sorteoSel && sorteoSel.estatus !== 'activo' && (
          <div className="space-y-3 text-center">
            <AvisoSinCartones detalle="Este sorteo ya empezó y las ventas están cerradas." />
            {misSorteos.length > 0 && <button type="button" onClick={() => setVista('jugar')} className="btn-amarillo rounded-2xl px-6 py-3 text-lg">Ir a mis cartones</button>}
          </div>
        )}

        {selectedSorteoId && sorteoSel && sorteoSel.estatus === 'activo' && !sorteoSel.ventas_habilitadas && (
          <AvisoSinCartones espera={false} detalle="Las ventas de este sorteo todavía no están habilitadas. Vuelve en un momento." />
        )}

        {selectedSorteoId && sorteoSel && sorteoSel.estatus === 'activo' && sorteoSel.ventas_habilitadas && (
          <div id="elige-tus-cartones">
            <TiendaCartones
              sorteo={sorteoSel}
              patrones={patrones}
              gruposMap={gruposMap}
              seleccionados={seleccionados}
              setSeleccionados={setSeleccionados}
              toggleNumero={toggleNumero}
              cantidadAzar={cantidadAzar}
              setCantidadAzar={setCantidadAzar}
              elegirAzar={elegirAzar}
              onConfirmar={confirmarCompra}
              comprando={comprando}
              error={error}
              montoAPagar={montoAPagar}
              gruposSeleccionados={gruposSeleccionados}
              avisoLimite={avisoLimite}
              onCambiarSorteo={sorteosCompra.length > 1 ? () => { setSelectedSorteoId(null); setSeleccionados(new Set()); } : null}
            />
          </div>
        )}
      </div>

      <div id="sala-de-juego" className={vista === 'jugar' ? '' : 'hidden'}>
        {proximos.length > 0 && (
          <div className="rounded-2xl px-4 py-3 mb-3 text-sm" style={{ background: '#eff6ff', border: '2px solid #60a5fa', color: '#1e3a8a' }}>
            {proximos.map((x) => (
              <div key={x.sorteo_id}>
                🗓️ <b>Próximo sorteo{x.nombre ? `: ${x.nombre}` : ''}</b>{x.fecha_hora ? ` (${x.fecha_hora.replace('T', ' ')})` : ''} — tienes <b>{x.cantidad} {x.cantidad === 1 ? 'carta' : 'cartas'}</b>
                {x.pagadas ? ` (${x.pagadas} pagada${x.pagadas === 1 ? '' : 's'})` : ' por pagar'}. Aquí las verás para jugar cuando el administrador active ese sorteo.
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
          <h2 className="text-xl font-bold text-violet-100">Mis Cartones · Sala de Juego</h2>
          <div className="flex items-center flex-wrap gap-2">
            {/* Visible aunque el jugador todavía no tenga cartas propias: puede
                entrar solo a jugar por otra persona sin haber comprado nada. */}
            {!!delegarSorteoId && (
              <button
                type="button"
                onClick={abrirDelegar}
                className="text-xs font-semibold text-violet-300 hover:text-violet-200 bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/40 rounded-lg px-2.5 py-2 shrink-0"
              >🎭 Jugar por otra persona</button>
            )}
            {misSorteos.length > 0 && (
              <Select className="w-40" value={juegoSorteoId || ''} onChange={(e) => setJuegoSorteoId(Number(e.target.value))}>
                {misSorteos.map((id) => {
                  // Busca nombre/color en los sorteos activos para una etiqueta
                  // más clara -- si ya no está activo (finalizado hace rato y el
                  // jugador todavía tiene la pestaña abierta), cae al "#id" de siempre.
                  const s = sorteosActivos.find((s) => s.id === id);
                  const etiqueta = s ? (s.nombre || `Sorteo #${id} · ${s.color}`) : `Sorteo #${id}`;
                  return <option key={id} value={id}>{etiqueta}</option>;
                })}
              </Select>
            )}
            <label className="flex items-center gap-2 text-sm text-slate-300 bg-slate-800/60 px-3 py-2 rounded-lg border border-slate-700 whitespace-nowrap">
              <input type="checkbox" checked={marcarEnCarton} onChange={(e) => setMarcarEnCarton(e.target.checked)} /> Marcar tocando el cartón
            </label>
            <label
              className="flex items-center gap-2 text-sm text-slate-300 bg-slate-800/60 px-3 py-2 rounded-lg border border-slate-700 whitespace-nowrap"
              title="Activado: cada número cantado se marca solo en tus cartones y en el panel 1-75. Apagado: los marcas tú tocándolos. Tu bingo se detecta igual en los dos casos."
            >
              <input
                type="checkbox"
                checked={!!user?.marcadoAutomatico}
                disabled={guardandoMarcadoAuto}
                onChange={toggleMarcadoAutomatico}
              /> 🪄 Marcado automático
            </label>
            {sorteoJuego?.vozAnuncianteActiva && (
              <button
                type="button"
                onClick={() => setVozActiva((v) => !v)}
                title="Anunciar por voz cada número cantado (solo para vos, en este dispositivo)"
                className={`text-xs px-3 py-2 rounded-lg border transition whitespace-nowrap ${vozActiva ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300' : 'bg-slate-800/60 border-slate-700 text-slate-400'}`}
              >
                {vozActiva ? '🔊 Voz' : '🔇 Voz'}
              </button>
            )}
            <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs shrink-0">
              <button
                type="button"
                onClick={() => setVistaJuego('lado')}
                className={`px-2.5 py-2 font-semibold transition ${vistaJuego === 'lado' ? 'bg-bingopurple text-white' : 'bg-slate-800/60 text-slate-400 hover:bg-slate-800'}`}
              >
                ↔️ Lado a lado
              </button>
              <button
                type="button"
                onClick={() => setVistaJuego('apilado')}
                className={`px-2.5 py-2 font-semibold transition ${vistaJuego === 'apilado' ? 'bg-bingopurple text-white' : 'bg-slate-800/60 text-slate-400 hover:bg-slate-800'}`}
              >
                ⬇️ Apilado
              </button>
            </div>
          </div>
        </div>
        {solicitudesRecibidas.length > 0 && (
          <Card className="border-violet-500/50 bg-violet-500/5 space-y-2 mb-4">
            <h3 className="text-sm font-bold text-violet-300">🎭 Te piden jugar tus cartas</h3>
            {solicitudesRecibidas.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 bg-slate-800/60 rounded-lg px-3 py-2 text-sm flex-wrap">
                <span><b className="text-slate-100">{s.solicitanteNombre}</b> quiere jugar tu Carta {s.grupos.join(', ')}</span>
                <div className="flex gap-2 shrink-0">
                  <Button variant="success" className="text-xs px-2.5 py-1.5" onClick={() => responderSolicitud(s.id, true)}>✅ Aprobar</Button>
                  <Button variant="danger" className="text-xs px-2.5 py-1.5" onClick={() => responderSolicitud(s.id, false)}>❌ Rechazar</Button>
                </div>
              </div>
            ))}
          </Card>
        )}
        {juegoSorteoId ? (
          <div className="space-y-4">
            <Card>
              {!enJuego && (
                <div className="bg-slate-800/60 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-300 text-center">
                  {sorteoJuego?.estatus === 'finalizado'
                    ? '🏁 Este sorteo ya finalizó.'
                    : '⏳ Esperando a que el administrador inicie el juego. Marca tus cartones según lo que cante el sorteador cuando comience.'}
                </div>
              )}
              {sorteoJuego?.soloCantados && sorteoJuego?.cantadorActivo && <p className="text-[11px] text-slate-400 mt-2">🔒 Solo puedes marcar los números que el administrador va cantando.</p>}
              {marcarError && <div className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 mt-2">{marcarError}</div>}
              {montoPendiente > 0 && (
                <div className="mt-4 bg-amber-500/10 border border-amber-500/40 rounded-lg px-3 py-2 text-sm text-amber-200 text-center space-y-2">
                  <div>⏳ Monto pendiente por pagar: <b>{money(montoPendiente)}</b></div>
                  <WhatsAppButton className="max-w-xs mx-auto" grupo="pago" />
                </div>
              )}
              {sorteoJuego?.figuras?.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-slate-700/50">
                  {sorteoJuego.figuras.filter((f) => !f.cerrada).map((f) => {
                    const abierta = figurasAbiertas.has(f.patron);
                    return (
                      <div key={f.patron} className="flex flex-col items-start gap-1">
                        <button
                          type="button"
                          onClick={() => toggleFiguraAbierta(f.patron)}
                          className={`text-xs px-2.5 py-1 rounded-full border transition ${
                            f.ganada
                              ? 'bg-slate-800/40 border-slate-700 text-slate-500 line-through'
                              : f.bloqueada
                              ? 'bg-slate-800/20 border-slate-700/60 text-slate-500'
                              : 'bg-bingopurple/20 border-bingopurple/40 text-violet-200 hover:bg-bingopurple/30'
                          }`}
                        >
                          {f.label}{f.ganada ? ((f.ganadores || []).some((g) => g.jugadorId === user.id) ? ' · 🏆 la ganaste tú' : ' · ya ganada') : f.bloqueada ? ` · 🔒 tras ${f.activaTrasLabel}` : ' · en juego'} {abierta ? '▲' : '▼'}
                        </button>
                        {abierta && f.preview && (
                          <div className="bg-slate-800/60 border border-slate-700 rounded-lg p-2">
                            <PatternGrid mask={f.preview} size={14} badge={badgeDePatron(f.patron)} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          {misGanadas.length > 0 && (
            <Card className="border-emerald-500/50 bg-emerald-500/5">
              <h3 className="text-sm font-bold text-emerald-300 mb-2">🏆 Mis Bingos Ganados en este Sorteo</h3>
              <div className="space-y-1.5">
                {misGanadas.map((g, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 bg-slate-800/40 rounded-lg px-3 py-1.5 text-sm">
                    <span className="text-emerald-200 font-semibold">🎉 {g.label}</span>
                    <span className="text-xs text-slate-400">
                      {g.grupo ? `Carta ${g.grupo}${g.letra ? ` · Cartón ${g.letra}` : ''}` : `Cartón #${g.carton_numero}`} · <b className="text-emerald-400">{money(g.premio)}</b>
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}
          {vistaJuego === 'lado' ? (
            <div className="space-y-2">
              {/* El historial de bolitas chicas se queda en su tarjeta propia,
                  ancho completo, ARRIBA de la fila de 2 columnas (misma
                  posición de siempre). La bola grande ya no va acá — se
                  movió adentro del Panel de apoyo (ver más abajo). Ya NO es
                  sticky: no hace falta que quede anclado en pantalla mientras
                  se scrollea, se va con el resto de la página como cualquier
                  tarjeta normal. */}
              {sorteoJuego?.cantadorActivo && (sorteoJuego?.numerosExtraidos || []).length > 1 && (
                <Card>
                  <HistorialBolas numerosExtraidos={sorteoJuego?.numerosExtraidos || []} />
                </Card>
              )}
              <div className="grid grid-cols-[112px,1fr] sm:grid-cols-[190px,1fr] gap-1 sm:gap-4">
                {/* Div propio en vez de <Card> acá: el padding p-5 de Card le
                    quitaría demasiado ancho a los números en esta columna angosta
                    del celular. Mismo estilo visual, con menos padding.
                    self-start + sticky: el panel no se estira a la altura de
                    "Mis Cartones" (que puede ser larga), y al scrollear se queda
                    fijo en pantalla en vez de desaparecer hacia arriba — vuelve a
                    su lugar normal al llegar de nuevo al principio de esta fila.
                    top fijo: el historial de arriba ya no es sticky, así que no
                    hay que dejarle lugar dinámico — este panel se ancla directo
                    a 8px del borde. */}
                <div
                  className="self-start sticky top-2 z-10 bg-slate-900/60 border border-bingopurple/30 rounded-2xl shadow-glow p-1 sm:p-2"
                >
                  <h3 className="text-xs font-bold text-violet-200 mb-1">Panel de apoyo · {marcadosGlobal.size}/75</h3>
                  <p className="text-xs text-slate-500 mb-1 hidden sm:block">Toca un número para marcarlo en todos tus cartones que lo tengan.</p>
                  {sorteoJuego?.cantadorActivo && (
                    <div className="mb-2 flex justify-center">
                      <BolaActual
                        numerosExtraidos={sorteoJuego?.numerosExtraidos || []}
                        onBolaClick={enJuego ? marcarNumeroGlobal : undefined}
                        marcadosGlobal={marcadosGlobal}
                      />
                    </div>
                  )}
                  <NumberBoard75 marcadosGlobal={marcadosGlobal} cercaGlobal={cercaGlobal} onToggle={enJuego ? marcarNumeroGlobal : undefined} compact />
                </div>
                {/* Mismo motivo: menos padding acá libera ancho para los cartones. */}
                <div className="bg-slate-900/60 border border-bingopurple/30 rounded-2xl shadow-glow p-2 sm:p-5">
                  <h3 className="text-sm font-bold text-violet-200 mb-3">Mis Cartones ({new Set(misCartones.map((c) => c.grupo)).size})</h3>
                  {/* minmax 216px (no 150px): un combo x4 (ComboCard compact)
                      necesita ~206px para sus 2 columnas internas de 97px -- con
                      un piso más chico, auto-fit metía más columnas de las que
                      un combo puede mostrar sin scroll horizontal interno. */}
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(216px,1fr))] gap-3">
                    {misCartonesGrid(true)}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Vista "apilado": el historial de bolitas chicas va en su
                  PROPIA tarjeta, separada del panel de apoyo (misma posición
                  de siempre) — pero ya NO sticky, se va con el resto de la
                  página al scrollear. La bola grande se movió adentro del
                  Panel de apoyo. */}
              {sorteoJuego?.cantadorActivo && (sorteoJuego?.numerosExtraidos || []).length > 1 && (
                <Card>
                  <HistorialBolas numerosExtraidos={sorteoJuego?.numerosExtraidos || []} />
                </Card>
              )}
              <Card>
                <h3 className="text-sm font-bold text-violet-200 mb-2">Panel de apoyo · {marcadosGlobal.size}/75</h3>
                <p className="text-xs text-slate-500 mb-2">Toca un número para marcarlo en todos tus cartones que lo tengan.</p>
                {sorteoJuego?.cantadorActivo && (
                  <div className="mb-3 flex justify-center">
                    <BolaActual
                      numerosExtraidos={sorteoJuego?.numerosExtraidos || []}
                      onBolaClick={enJuego ? marcarNumeroGlobal : undefined}
                      marcadosGlobal={marcadosGlobal}
                    />
                  </div>
                )}
                <NumberBoard75 marcadosGlobal={marcadosGlobal} cercaGlobal={cercaGlobal} onToggle={enJuego ? marcarNumeroGlobal : undefined} compact={false} />
              </Card>
              <Card>
                <h3 className="text-sm font-bold text-violet-200 mb-3">Mis Cartones ({new Set(misCartones.map((c) => c.grupo)).size})</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  {misCartonesGrid(false)}
                </div>
              </Card>
            </div>
          )}
          </div>
        ) : (
          <Card className="text-center space-y-2 py-8">
            <div className="text-4xl">🍀</div>
            <div className="text-xl font-black text-white">Todavía no tienes cartones</div>
            <p className="text-base text-slate-300 max-w-md mx-auto">
              Ve a la pestaña <b>Comprar</b>, escoge tus números y apártalos. Aparecerán aquí apenas el administrador confirme tu pago.
            </p>
            <button type="button" onClick={() => setVista('comprar')} className="btn-amarillo rounded-2xl px-6 py-3 text-lg uppercase">🎟️ Comprar cartones</button>
          </Card>
        )}
      </div>
    </div>
  );
}

// ===========================================================================
// LAYOUT ADMIN
// ===========================================================================
// Selector de forma para las casillas marcadas/LIBRE cuando hay un tema
// activo — "circulo" (bolita, default) o "cuadrado" (mismos colores del
// tema, sin redondear a círculo). No afecta a "Sin tema", que siempre es
// cuadrado sin brillo (ver MiniCard).
function FormaCartonPicker() {
  const { cardShape, refreshLogo } = useSettings();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function elegirForma(forma) {
    if (forma === cardShape || guardando) return;
    setGuardando(true);
    setError('');
    try {
      await apiFetch('/settings/card-shape', { method: 'PUT', body: JSON.stringify({ forma }) });
      await refreshLogo();
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  }

  const opciones = [
    { id: 'circulo', label: '⚪ Círculos', desc: '"Bolita" con brillo' },
    { id: 'cuadrado', label: '⬛ Cuadrados', desc: 'Mismos colores, sin redondear' },
  ];

  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>Forma de las casillas marcadas</Label>
        <p className="text-xs text-slate-500 mb-2">Solo aplica cuando hay un tema activo (no a "Sin tema").</p>
      </div>
      {error && <div className="text-sm text-red-400">{error}</div>}
      <div className="flex gap-2">
        {opciones.map((o) => (
          <button
            key={o.id}
            type="button"
            disabled={guardando}
            onClick={() => elegirForma(o.id)}
            className={`flex-1 text-center rounded-xl border-2 py-2 px-3 transition disabled:opacity-60 ${cardShape === o.id ? 'border-bingoaccent bg-bingopurple/10' : 'border-slate-700 hover:border-slate-600'}`}
          >
            <div className="text-sm font-semibold text-slate-200">{o.label}</div>
            <div className="text-[11px] text-slate-500">{o.desc}</div>
          </button>
        ))}
      </div>
    </Card>
  );
}

// Interruptor de "Bloquear cartones sin pago verificado" — mientras está
// activo, la sala de juego de cada jugador muestra sus cartones "vendido"
// (comprados, pago sin confirmar) borrosos con un candado encima en vez del
// cartón legible (ver MiniCard). Los ya "pagado" y los paneles de admin
// nunca se ven afectados.
function BloqueoCartonesToggle() {
  const { bloqueoCartonesPendientes, refreshLogo } = useSettings();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function alternar() {
    if (guardando) return;
    setGuardando(true);
    setError('');
    try {
      await apiFetch('/settings/bloqueo-cartones', { method: 'PUT', body: JSON.stringify({ activo: !bloqueoCartonesPendientes }) });
      await refreshLogo();
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  }

  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>🔒 Bloquear cartones sin pago verificado</Label>
        <p className="text-xs text-slate-500 mt-1">
          Si lo activás, cada jugador ve sus cartones recién comprados (pago sin confirmar) borrosos con un candado, con aviso de que debe pagar para verlos. Apenas confirmás el pago, se desbloquean solos.
        </p>
      </div>
      {error && <div className="text-sm text-red-400">{error}</div>}
      <button
        type="button"
        disabled={guardando}
        onClick={alternar}
        className={`w-full flex items-center gap-3 text-left rounded-xl border-2 py-2.5 px-3 transition disabled:opacity-60 ${bloqueoCartonesPendientes ? 'border-bingoaccent bg-bingopurple/10' : 'border-slate-700 hover:border-slate-600'}`}
      >
        <span className={`shrink-0 w-11 h-6 rounded-full relative transition ${bloqueoCartonesPendientes ? 'bg-bingoaccent' : 'bg-slate-700'}`}>
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${bloqueoCartonesPendientes ? 'left-5' : 'left-0.5'}`} />
        </span>
        <span className="text-sm font-semibold text-slate-200">{bloqueoCartonesPendientes ? 'Activado' : 'Desactivado'}</span>
      </button>
    </Card>
  );
}

// Interruptor de "No permitir deshacer bolillas ya cantadas" (ver PUT
// /sorteos/:id/llamar-numero y backend/sorteadorAuto.js): con esto activado, cantar un
// número es de una sola dirección -- ni el panel manual (tocarlo de nuevo) ni el
// sorteador automático pueden deshacer una bolilla ya salida. No es por sorteo: es una
// política general, para que valga siempre.
function BloqueoBolillasToggle() {
  const [activo, setActivo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { apiFetch('/settings/bloqueo-bolillas').then((d) => setActivo(!!d.activo)).catch(() => {}); }, []);

  async function alternar() {
    if (guardando) return;
    setGuardando(true);
    setError('');
    try {
      const d = await apiFetch('/settings/bloqueo-bolillas', { method: 'PUT', body: JSON.stringify({ activo: !activo }) });
      setActivo(d.activo);
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  }

  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>🔒 No permitir deshacer bolillas ya cantadas</Label>
        <p className="text-xs text-slate-500 mt-1">
          Con esto activado, una bolilla cantada no se puede quitar nunca -- ni tocándola de nuevo en el panel manual, ni con el sorteador automático. Útil si otras personas tienen acceso al panel y no querés que puedan "deshacer" una bolilla ya salida.
        </p>
      </div>
      {error && <div className="text-sm text-red-400">{error}</div>}
      <button
        type="button"
        disabled={guardando}
        onClick={alternar}
        className={`w-full flex items-center gap-3 text-left rounded-xl border-2 py-2.5 px-3 transition disabled:opacity-60 ${activo ? 'border-bingoaccent bg-bingopurple/10' : 'border-slate-700 hover:border-slate-600'}`}
      >
        <span className={`shrink-0 w-11 h-6 rounded-full relative transition ${activo ? 'bg-bingoaccent' : 'bg-slate-700'}`}>
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${activo ? 'left-5' : 'left-0.5'}`} />
        </span>
        <span className="text-sm font-semibold text-slate-200">{activo ? 'Activado' : 'Desactivado'}</span>
      </button>
    </Card>
  );
}

// Ritmo del Sorteador Automático (ver backend/sorteadorAuto.js): configuración global
// (no por sorteo) -- se define una sola vez acá y vale para cualquier sorteo que use el
// sorteador. El botón de Iniciar/Pausar/Reanudar/Detener sigue estando en el panel de
// cada sorteo (Admin → Sorteos → Números Cantados); este ritmo es lo único que se mudó.
function SorteadorRitmoConfig() {
  const [ritmoMin, setRitmoMin] = useState(2);
  const [ritmoMax, setRitmoMax] = useState(4);
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    apiFetch('/settings/sorteador-ritmo').then((d) => { setRitmoMin(d.ritmoMin); setRitmoMax(d.ritmoMax); }).catch(() => {});
  }, []);

  async function guardar() {
    setGuardando(true);
    setMsg('');
    try {
      const d = await apiFetch('/settings/sorteador-ritmo', { method: 'PUT', body: JSON.stringify({ ritmoMin: Number(ritmoMin), ritmoMax: Number(ritmoMax) }) });
      setRitmoMin(d.ritmoMin);
      setRitmoMax(d.ritmoMax);
      setMsg('✅ Ritmo guardado');
      setTimeout(() => setMsg(''), 2000);
    } catch (e) { setMsg(e.message); }
    finally { setGuardando(false); }
  }

  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>🎲 Ritmo del Sorteador Automático</Label>
        <p className="text-xs text-slate-500 mt-1">
          Cada bolilla sale sola, a un tiempo al azar entre el mínimo y el máximo — así no se ve como un patrón exacto y repetido al publicarse en el grupo de WhatsApp. Vale para cualquier sorteo que use el sorteador (se inicia, pausa y detiene desde el panel de cada sorteo).
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label>Mínimo (seg)</Label>
          <Input type="number" min={1} max={60} value={ritmoMin} onChange={(e) => setRitmoMin(e.target.value)} className="w-24" />
        </div>
        <div>
          <Label>Máximo (seg)</Label>
          <Input type="number" min={1} max={60} value={ritmoMax} onChange={(e) => setRitmoMax(e.target.value)} className="w-24" />
        </div>
        <Button disabled={guardando} onClick={guardar}>{guardando ? 'Guardando...' : 'Guardar ritmo'}</Button>
      </div>
      {msg && <div className="text-sm text-emerald-400">{msg}</div>}
    </Card>
  );
}

// Temporizador de liberación automática de cartones pendientes de pago: el
// admin fija cuántos minutos esperar desde que un jugador aparta un cartón
// (queda 'vendido', sin pago verificado) antes de devolverlo solo a
// 'disponible' si nadie confirmó el pago -- ver backend/liberarPendientes.js
// (corre en segundo plano cada 30s, no depende de que nadie tenga la app
// abierta). 0/vacío = desactivado, como viene por defecto. Vive en el Panel
// Sorteador (ver render, debajo de WhatsappLivePanel/"Configuración de
// Textos") y no en la pestaña general de Configuración -- es un setting
// global (no por sorteo), pero se edita ahí porque es donde el admin ya
// gestiona pendientes/pagos con el botón "Liberar Pendientes" manual.
// Figuras del sistema (catálogo fijo, ver patterns.js): el admin puede
// ocultar las que no quiera ofrecer al armar un sorteo. No se borran de
// verdad -- un sorteo viejo que ya las tenga elegidas sigue funcionando igual.
function FigurasSistemaConfig() {
  const [figuras, setFiguras] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [cambiando, setCambiando] = useState(null); // key en proceso, para deshabilitar su switch mientras guarda

  function cargar() {
    apiFetch('/patrones-personalizados/sistema')
      .then((d) => setFiguras(d.patrones))
      .catch(() => {})
      .finally(() => setCargando(false));
  }
  useEffect(cargar, []);

  async function alternar(key, visible) {
    setCambiando(key);
    setFiguras((prev) => prev.map((f) => (f.key === key ? { ...f, visible } : f))); // optimista
    try {
      await apiFetch(`/patrones-personalizados/sistema/${key}`, { method: 'PUT', body: JSON.stringify({ visible }) });
    } catch (e) {
      setFiguras((prev) => prev.map((f) => (f.key === key ? { ...f, visible: !visible } : f))); // revierte si falló
    } finally {
      setCambiando(null);
    }
  }

  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>🔷 Figuras del sistema</Label>
        <p className="text-xs text-slate-500 mt-1">
          Desmarca las que no quieras ofrecer al crear un sorteo. Los sorteos que ya las estén usando no se afectan.
        </p>
      </div>
      {!cargando && (
        <div className="grid sm:grid-cols-2 gap-2">
          {figuras.map((f) => (
            <label key={f.key} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 border cursor-pointer ${f.visible ? 'border-bingoaccent bg-bingopurple/10' : 'border-slate-700 opacity-60'}`}>
              <input
                type="checkbox"
                checked={f.visible}
                disabled={cambiando === f.key}
                onChange={(e) => alternar(f.key, e.target.checked)}
                className="accent-bingoaccent"
              />
              <PatternGrid mask={f.preview} size={12} />
              <span className="text-sm">{f.label}</span>
            </label>
          ))}
        </div>
      )}
    </Card>
  );
}

function LiberacionPendientesConfig() {
  const [minutos, setMinutos] = useState('');
  const [minutosGuardado, setMinutosGuardado] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/settings/liberacion-pendientes')
      .then((d) => { setMinutos(String(d.minutos || '')); setMinutosGuardado(d.minutos || 0); })
      .catch(() => {})
      .finally(() => setCargando(false));
  }, []);

  async function guardar() {
    const n = minutos === '' ? 0 : Math.trunc(Number(minutos));
    if (!Number.isFinite(n) || n < 0) { setError('Ingresá un número de minutos válido (0 o mayor)'); return; }
    setGuardando(true);
    setError('');
    setMsg('');
    try {
      await apiFetch('/settings/liberacion-pendientes', { method: 'PUT', body: JSON.stringify({ minutos: n }) });
      setMinutos(String(n || ''));
      setMinutosGuardado(n);
      setMsg('Guardado');
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  }

  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>⏱️ Liberar cartones pendientes de pago automáticamente</Label>
        <p className="text-xs text-slate-500 mt-1">
          Cuando un jugador aparta un cartón (queda "vendido", pago sin confirmar) y pasan estos minutos sin que vos confirmes el pago, el cartón vuelve solo a "disponible" para que otro lo pueda comprar. Dejá en 0 para desactivarlo (nunca libera solo, como hasta ahora).
        </p>
      </div>
      {!cargando && (
        <div className="flex items-end gap-3">
          <div className="w-40">
            <Label>Minutos de espera</Label>
            <Input
              type="number" min="0" step="1"
              value={minutos}
              onChange={(e) => setMinutos(e.target.value)}
              placeholder="0 = desactivado"
            />
          </div>
          <Button disabled={guardando}
            onClick={guardar}>{guardando ? 'Guardando...' : 'Guardar'}</Button>
        </div>
      )}
      {msg && <div className="text-sm text-emerald-400">{msg}</div>}
      {error && <div className="text-sm text-red-400">{error}</div>}
      <p className="text-xs text-slate-500">
        {minutosGuardado > 0
          ? `Activo: los cartones sin pago verificado se liberan solos a los ${minutosGuardado} minuto(s) de apartados.`
          : 'Desactivado: los cartones apartados quedan esperando indefinidamente hasta que vos los liberes o confirmes el pago a mano.'}
      </p>
    </Card>
  );
}

// Recordatorio de pago: mientras un jugador tenga cartones pendientes, le
// habla el texto de acá en voz cada minuto (si tiene la app abierta) y le
// llega como notificación nativa aunque tenga el navegador minimizado o
// haya cambiado de app (ver RecordatorioPago en el lado del jugador, y
// backend/recordatorioPago.js que manda las notificaciones). Interruptor
// global — afecta a todos los sorteos a la vez, no uno por uno.
function RecordatorioPagoConfig() {
  const [activo, setActivo] = useState(false);
  const [texto, setTexto] = useState('');
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/settings/recordatorio-pago')
      .then((d) => { setActivo(!!d.activo); setTexto(d.texto || ''); })
      .catch(() => {})
      .finally(() => setCargando(false));
  }, []);

  async function guardar(nuevoActivo) {
    if (nuevoActivo && !texto.trim()) { setError('Escribí el texto del recordatorio'); return; }
    setGuardando(true);
    setError('');
    setMsg('');
    try {
      const d = await apiFetch('/settings/recordatorio-pago', { method: 'PUT', body: JSON.stringify({ activo: nuevoActivo, texto }) });
      setActivo(d.activo);
      setTexto(d.texto);
      setMsg('Guardado');
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  }

  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>⏰ Recordatorio de pago a jugadores con cartones pendientes</Label>
        <p className="text-xs text-slate-500 mt-1">
          Mientras un jugador tenga cartones "vendido" (pago sin confirmar), le repetimos este aviso cada minuto: en voz mientras tenga la app abierta, y como notificación del sistema aunque haya minimizado el navegador o cambiado de app (los navegadores no permiten voz cuando la app está realmente cerrada, solo la notificación).
        </p>
      </div>
      {!cargando && (
        <>
          <div>
            <Label>Texto del recordatorio</Label>
            <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Recuerde enviar el pago de sus cartones" />
          </div>
          <button
            type="button"
            disabled={guardando}
            onClick={() => guardar(!activo)}
            className={`w-full flex items-center gap-3 text-left rounded-xl border-2 py-2.5 px-3 transition disabled:opacity-60 ${activo ? 'border-bingoaccent bg-bingopurple/10' : 'border-slate-700 hover:border-slate-600'}`}
          >
            <span className={`shrink-0 w-11 h-6 rounded-full relative transition ${activo ? 'bg-bingoaccent' : 'bg-slate-700'}`}>
              <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${activo ? 'left-5' : 'left-0.5'}`} />
            </span>
            <span className="text-sm font-semibold text-slate-200">{activo ? 'Activado' : 'Desactivado'}</span>
          </button>
          {texto.trim() && (
            <Button variant="ghost" className="!py-1.5 text-xs" disabled={guardando} onClick={() => guardar(activo)}>
              {guardando ? 'Guardando...' : 'Guardar texto'}
            </Button>
          )}
        </>
      )}
      {msg && <div className="text-sm text-emerald-400">{msg}</div>}
      {error && <div className="text-sm text-red-400">{error}</div>}
    </Card>
  );
}

// Selector del tema visual de los cartones (ver CARD_THEMES) — cada opción
// muestra una miniatura de las 5 franjas de color del encabezado + el ícono
// de la casilla LIBRE, para elegir a ojo sin tener que abrir un cartón real.
function TemaCartonPicker() {
  const { cardTheme, refreshLogo } = useSettings();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function elegirTema(id) {
    if (id === cardTheme || guardando) return;
    setGuardando(true);
    setError('');
    try {
      await apiFetch('/settings/card-theme', { method: 'PUT', body: JSON.stringify({ tema: id }) });
      await refreshLogo(); // refresca /settings/public, que ahora también trae cardTheme
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  }

  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>Tema visual de los cartones</Label>
      </div>
      {error && <div className="text-sm text-red-400">{error}</div>}
      {/* max-height + overflow-y-auto: con ~70 temas la lista completa no
          entra en pantalla — sin esto, la página de Configuración quedaba
          gigante y había que scrollear TODA la pantalla para llegar a lo
          que sigue (Usuarios administradores, etc). */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-80 overflow-y-auto pr-1 -mr-1">
        {CARD_THEME_IDS.map((id) => {
          const t = CARD_THEMES[id];
          const activo = cardTheme === id;
          const dots = t.plano ? Array(5).fill('#475569') : t.headerColores;
          return (
            <button
              key={id}
              type="button"
              disabled={guardando}
              onClick={() => elegirTema(id)}
              className={`text-left rounded-xl border-2 p-2 transition disabled:opacity-60 ${activo ? 'border-bingoaccent bg-bingopurple/10' : 'border-slate-700 hover:border-slate-600'}`}
            >
              {/* Vista previa con el fondo ilustrado propio de cada tema (ver FONDOS_ILUSTRADOS). */}
              <div
                className="flex gap-0.5 mb-1.5 p-1.5 pt-4 rounded-lg"
                style={t.plano ? undefined : { border: '1px solid ' + t.bordeColor, background: (t.cartonImagen ? 'url("' + t.cartonImagen + '") center / cover no-repeat, ' : '') + fondoCartonReal(t) }}
              >
                {dots.map((hex, i) => <div key={i} className="flex-1 h-4 rounded-sm" style={{ background: hex }} />)}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-base leading-none">{t.plano ? '⬜' : t.libre}</span>
                <span className="text-xs font-semibold text-slate-200 truncate">{t.nombre}</span>
                {activo && <span className="ml-auto text-[10px] text-bingoaccent font-bold shrink-0">✓</span>}
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}


const SONIDO_CATEGORIA_INFO = {
  alerta: { titulo: '🔔 Aviso: te falta un número', ayuda: 'Suena en la sala del jugador cada vez que un cartón entra "cerca de ganar".' },
  fanfarria: { titulo: '🎉 Fanfarria de BINGO', ayuda: 'Suena en la sala de todos los jugadores cuando se confirma un ganador.' },
  musica: { titulo: '🎵 Música de tensión', ayuda: 'Suena en loop mientras algún cartón tuyo esté "cerca de ganar", y se corta apenas deja de estarlo.' },
};

// Panel de Configuración: elegir/subir el sonido de aviso, la fanfarria de
// BINGO y la música de tensión (ver reproducirSonido/useMusicaTension más
// arriba). Los tres comparten una sola carga de /settings/sounds.
function AdminSonido() {
  const { refreshLogo } = useSettings();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [subiendo, setSubiendo] = useState(null); // categoría en curso de subida
  const [previewKey, setPreviewKey] = useState(null); // loop de música en reproducción ("categoria:preset:x" o "categoria:custom:id")
  const [duracionInput, setDuracionInput] = useState('8'); // input de "por tiempo fijo" de la música de tensión
  const [volumenInput, setVolumenInput] = useState(100); // medidor de volumen de la música de tensión (0-100)
  const previewHandleRef = useRef(null);
  const guardarVolumenTimeoutRef = useRef(null);

  function cargar() {
    return apiFetch('/settings/sounds').then(setDatos).catch((e) => setError(e.message));
  }
  useEffect(() => { cargar(); }, []);
  useEffect(() => () => { previewHandleRef.current && previewHandleRef.current.stop(); clearTimeout(guardarVolumenTimeoutRef.current); }, []); // corta el preview al salir de la página
  useEffect(() => { if (datos) setDuracionInput(String(datos.seleccion.musica.duracionSeg || 8)); }, [datos]);
  useEffect(() => { if (datos) setVolumenInput(datos.seleccion.musica.volumen ?? 100); }, [datos]);

  function detenerPreview() {
    if (previewHandleRef.current) { previewHandleRef.current.stop(); previewHandleRef.current = null; }
    setPreviewKey(null);
  }

  function probarUnaVez(categoria, opcion) {
    reproducirSonido(categoria, opcion.tipo === 'custom' ? { tipo: 'custom', url: opcion.url } : { tipo: 'preset', nombre: opcion.nombre });
  }

  function probarMusica(categoria, opcion) {
    const key = `${categoria}:` + (opcion.tipo === 'custom' ? `custom:${opcion.id}` : `preset:${opcion.nombre}`);
    if (previewKey === key) { detenerPreview(); return; }
    detenerPreview();
    try {
      const conVolumen = categoria === 'musica' ? { ...opcion, volumen: volumenInput } : opcion;
      previewHandleRef.current = iniciarSonidoMusica(conVolumen, { loop: true });
      setPreviewKey(key);
    } catch (e) { /* Web Audio no disponible, no es crítico */ }
  }

  const modoMusica = (datos && datos.seleccion.musica.modo) || 'continuo';

  async function guardarModoMusica(modo, duracionSeg) {
    setError('');
    try {
      await apiFetch('/settings/sounds/musica-modo', { method: 'PUT', body: JSON.stringify({ modo, duracionSeg: Number(duracionSeg) || 8 }) });
      await Promise.all([cargar(), refreshLogo()]);
    } catch (e) { setError(e.message); }
  }

  // El medidor se mueve en vivo (sin lag) sobre el preview en curso y recién
  // guarda al backend 400ms después de soltar, para no spamear al servidor
  // mientras se arrastra el slider.
  function cambiarVolumen(v) {
    setVolumenInput(v);
    if (previewHandleRef.current) previewHandleRef.current.setVolumen(v / 100);
    clearTimeout(guardarVolumenTimeoutRef.current);
    guardarVolumenTimeoutRef.current = setTimeout(async () => {
      setError('');
      try {
        await apiFetch('/settings/sounds/musica-volumen', { method: 'PUT', body: JSON.stringify({ volumen: v }) });
        await refreshLogo();
      } catch (e) { setError(e.message); }
    }, 400);
  }

  async function seleccionar(categoria, seleccion) {
    setError('');
    try {
      await apiFetch('/settings/sounds/seleccion', { method: 'PUT', body: JSON.stringify({ categoria, seleccion }) });
      await Promise.all([cargar(), refreshLogo()]);
    } catch (e) { setError(e.message); }
  }

  async function subirArchivo(categoria, file) {
    setSubiendo(categoria);
    setError('');
    try {
      const fd = new FormData();
      fd.append('archivo', file);
      fd.append('categoria', categoria);
      fd.append('nombre', file.name);
      const d = await apiFetch('/settings/sounds/upload', { method: 'POST', body: fd });
      await seleccionar(categoria, `custom:${d.asset.id}`);
    } catch (e) { setError(e.message); }
    finally { setSubiendo(null); }
  }

  function elegirArchivo(categoria, e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) subirArchivo(categoria, f);
  }

  async function borrarAsset(categoria, id) {
    if (!confirm('¿Eliminar este sonido subido? No se puede deshacer.')) return;
    setError('');
    try {
      await apiFetch(`/settings/sounds/${id}`, { method: 'DELETE' });
      await Promise.all([cargar(), refreshLogo()]);
    } catch (e) { setError(e.message); }
  }

  if (!datos) return null;

  return (
    <Card className="space-y-5 max-w-xl">
      <div>
        <Label>Sonido y música</Label>
        <p className="text-xs text-slate-500 mt-1">Elegí entre los sonidos incluidos o subí los tuyos (ej. tu propia música de suspenso) — quedan guardados para volver a elegirlos sin tener que subirlos de nuevo.</p>
      </div>
      {error && <div className="text-sm text-red-400">{error}</div>}
      {['alerta', 'fanfarria', 'musica'].map((categoria) => {
        const info = SONIDO_CATEGORIA_INFO[categoria];
        const sel = datos.seleccion[categoria];
        const lib = datos.biblioteca[categoria];
        const selKey = sel.tipo === 'custom' ? `custom:${sel.id}` : sel.tipo === 'preset' ? `preset:${sel.nombre}` : 'off';
        const esMusica = categoria === 'musica';
        return (
          <div key={categoria} className="space-y-1.5 border-t border-slate-800 pt-4 first:border-t-0 first:pt-0">
            <div className="text-sm font-semibold text-violet-100">{info.titulo}</div>
            <p className="text-xs text-slate-500 mb-1.5">{info.ayuda}</p>

            <button
              type="button"
              onClick={() => seleccionar(categoria, 'off')}
              className={`w-full flex items-center gap-2 text-left rounded-lg border px-3 py-2 text-sm transition ${selKey === 'off' ? 'border-bingoaccent bg-bingopurple/10 text-violet-100' : 'border-slate-700 text-slate-300 hover:border-slate-600'}`}
            >
              🔇 Apagado
              {selKey === 'off' && <span className="ml-auto text-bingoaccent text-xs font-bold shrink-0">✓</span>}
            </button>

            {lib.presets.map((p) => {
              const key = `preset:${p.nombre}`;
              const activo = selKey === key;
              const previewing = esMusica && previewKey === `${categoria}:${key}`;
              return (
                <div key={key} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${activo ? 'border-bingoaccent bg-bingopurple/10' : 'border-slate-700'}`}>
                  <button type="button" onClick={() => seleccionar(categoria, key)} className={`flex-1 text-left ${activo ? 'text-violet-100' : 'text-slate-300'}`}>{p.etiqueta}</button>
                  <button
                    type="button"
                    onClick={() => (esMusica ? probarMusica(categoria, { tipo: 'preset', nombre: p.nombre }) : probarUnaVez(categoria, { tipo: 'preset', nombre: p.nombre }))}
                    className="text-xs text-bingoaccent shrink-0 px-1"
                  >
                    {previewing ? '■' : '▶'}
                  </button>
                  {activo && <span className="text-bingoaccent text-xs font-bold shrink-0">✓</span>}
                </div>
              );
            })}

            {lib.custom.map((a) => {
              const key = `custom:${a.id}`;
              const activo = selKey === key;
              const previewing = esMusica && previewKey === `${categoria}:${key}`;
              return (
                <div key={key} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${activo ? 'border-bingoaccent bg-bingopurple/10' : 'border-slate-700'}`}>
                  <button type="button" onClick={() => seleccionar(categoria, key)} className={`flex-1 text-left truncate ${activo ? 'text-violet-100' : 'text-slate-300'}`}>🎵 {a.nombre}</button>
                  <button
                    type="button"
                    onClick={() => (esMusica ? probarMusica(categoria, { tipo: 'custom', id: a.id, url: a.url }) : probarUnaVez(categoria, { tipo: 'custom', url: a.url }))}
                    className="text-xs text-bingoaccent shrink-0 px-1"
                  >
                    {previewing ? '■' : '▶'}
                  </button>
                  {activo && <span className="text-bingoaccent text-xs font-bold shrink-0">✓</span>}
                  <button type="button" onClick={() => borrarAsset(categoria, a.id)} className="text-xs text-red-400 shrink-0 px-1">🗑</button>
                </div>
              );
            })}

            <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer mt-1">
              <span className="px-2 py-1 rounded border border-slate-700 hover:border-slate-600">
                {subiendo === categoria ? 'Subiendo...' : '+ Subir archivo propio (mp3, ogg, wav, m4a)'}
              </span>
              <input
                type="file"
                accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/webm,audio/x-m4a"
                className="hidden"
                disabled={subiendo === categoria}
                onChange={(e) => elegirArchivo(categoria, e)}
              />
            </label>

            {esMusica && selKey !== 'off' && (
              <div className="mt-2 pt-2 border-t border-slate-800/60 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
                  <span>🔊 Volumen</span>
                  <span className="ml-auto font-normal text-slate-500">{volumenInput}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={volumenInput}
                  onChange={(e) => cambiarVolumen(Number(e.target.value))}
                  className="w-full accent-bingoaccent"
                />
                <div className="text-xs font-semibold text-slate-400 pt-1">¿Cuándo y cómo suena?</div>
                {[
                  { valor: 'continuo', etiqueta: 'Continuo — suena todo el tiempo que haya tensión' },
                  { valor: 'una_vez', etiqueta: 'Una vez — un solo disparo al entrar en tensión' },
                  { valor: 'duracion', etiqueta: 'Por tiempo fijo — X segundos al entrar en tensión' },
                ].map((op) => (
                  <button
                    key={op.valor}
                    type="button"
                    onClick={() => guardarModoMusica(op.valor, duracionInput)}
                    className={`w-full flex items-center gap-2 text-left rounded-lg border px-3 py-2 text-xs transition ${modoMusica === op.valor ? 'border-bingoaccent bg-bingopurple/10 text-violet-100' : 'border-slate-700 text-slate-400 hover:border-slate-600'}`}
                  >
                    {op.etiqueta}
                    {modoMusica === op.valor && <span className="ml-auto text-bingoaccent font-bold shrink-0">✓</span>}
                  </button>
                ))}
                {modoMusica === 'duracion' && (
                  <div className="flex items-center gap-2 pl-1 pt-1">
                    <Input
                      type="number"
                      min="3"
                      max="60"
                      value={duracionInput}
                      onChange={(e) => setDuracionInput(e.target.value)}
                      className="!w-20"
                    />
                    <span className="text-xs text-slate-500">segundos</span>
                    <Button variant="ghost" className="!py-1 !px-2 text-xs" onClick={() => guardarModoMusica('duracion', duracionInput)}>Guardar</Button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
}

// Categorías de la pantalla de Configuración -- separa lo que antes era una
// sola lista larga de Cards en pestañas, para que agregar funciones nuevas
// (ej. el bot de WhatsApp, con más por venir) no la haga cada vez más larga
// de recorrer.
const CONFIG_CATEGORIAS = [
  { key: 'general', label: 'General', icon: '⚙️' },
  { key: 'cartones', label: 'Cartones', icon: '🎫' },
  { key: 'sorteador', label: 'Sorteador', icon: '🎲' },
  { key: 'bancarios', label: 'Datos bancarios', icon: '🏦' },
  { key: 'sonido', label: 'Sonido', icon: '🔊' },
  { key: 'bot', label: 'Bot de WhatsApp', icon: '🤖' },
  { key: 'usuarios', label: 'Usuarios', icon: '👤' },
];

// Enlaces directos para compartir con los jugadores (inicio, sala de juego y consulta de cartones).
function EnlacesDirectos() {
  const base = window.location.origin + window.location.pathname;
  const enlaces = [
    { clave: 'inicio', icono: '🏠', etiqueta: 'Entrada (bienvenida y consulta)', url: base },
    { clave: 'consulta', icono: '🔎', etiqueta: 'Consulta de cartones directa', url: base + '?ver=consulta' },
  ];
  const [copiado, setCopiado] = useState('');
  function copiar(e) {
    try { navigator.clipboard.writeText(e.url); } catch (err) { /* sin portapapeles: se puede copiar a mano */ }
    setCopiado(e.clave);
    setTimeout(() => setCopiado(''), 1800);
  }
  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <h3 className="font-bold text-violet-100">🔗 Enlaces directos</h3>
        <p className="text-xs text-slate-500">Compártelos con los jugadores. La sala de juego pide el nombre y WhatsApp si todavía no entraron; la consulta se abre siempre, aunque ya hayas iniciado sesión.</p>
      </div>
      {enlaces.map((e) => (
        <div key={e.clave} className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <div className="text-xs text-slate-400">{e.icono} {e.etiqueta}</div>
            <Input readOnly value={e.url} onFocus={(ev) => ev.target.select()} />
          </div>
          <Button variant="ghost" className="shrink-0 mt-4" onClick={() => copiar(e)}>{copiado === e.clave ? '✅ Copiado' : '📋 Copiar'}</Button>
        </div>
      ))}
    </Card>
  );
}

function AdminConfiguracion() {
  const { user } = useAuth();
  const { whatsappLink, whatsappPagoLink, refresh, logoUrl, cartonFondoUrl, refreshLogo, loginSubtitle } = useSettings();
  // Se recuerda la pestaña elegida entre sesiones, mismo criterio que otras
  // preferencias de vista de la app (ej. bingo_vista_juego).
  const [categoriaConfig, setCategoriaConfig] = useState(() => { const g = localStorage.getItem('bingo_config_categoria'); return CONFIG_CATEGORIAS.some((c) => c.key === g) ? g : 'general'; });
  useEffect(() => { localStorage.setItem('bingo_config_categoria', categoriaConfig); }, [categoriaConfig]);
  const [link, setLink] = useState(whatsappLink);
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { setLink(whatsappLink); }, [whatsappLink]);

  const [linkPago, setLinkPago] = useState(whatsappPagoLink);
  const [guardandoPago, setGuardandoPago] = useState(false);
  const [msgPago, setMsgPago] = useState('');
  useEffect(() => { setLinkPago(whatsappPagoLink); }, [whatsappPagoLink]);

  const [subtitulo, setSubtitulo] = useState(loginSubtitle);
  const [guardandoSubtitulo, setGuardandoSubtitulo] = useState(false);
  const [msgSubtitulo, setMsgSubtitulo] = useState('');
  useEffect(() => { setSubtitulo(loginSubtitle); }, [loginSubtitle]);

  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [subiendoLogo, setSubiendoLogo] = useState(false);
  const [msgLogo, setMsgLogo] = useState('');

  const [cartonFondoFile, setCartonFondoFile] = useState(null);
  const [cartonFondoPreview, setCartonFondoPreview] = useState('');
  const [subiendoCartonFondo, setSubiendoCartonFondo] = useState(false);
  const [eliminandoCartonFondo, setEliminandoCartonFondo] = useState(false);
  const [msgCartonFondo, setMsgCartonFondo] = useState('');

  const [usuarios, setUsuarios] = useState([]);
  const [nuevoUsuario, setNuevoUsuario] = useState('');
  const [nuevaClave, setNuevaClave] = useState('');
  const [creandoUsuario, setCreandoUsuario] = useState(false);
  const [msgUsuario, setMsgUsuario] = useState('');
  const [editandoClaveId, setEditandoClaveId] = useState(null);
  const [claveNueva, setClaveNueva] = useState('');
  const [guardandoClave, setGuardandoClave] = useState(false);

  function cargarUsuarios() {
    apiFetch('/auth/usuarios').then((d) => setUsuarios(d.usuarios));
  }
  useEffect(() => { cargarUsuarios(); }, []);

  async function crearUsuario() {
    setCreandoUsuario(true);
    setMsgUsuario('');
    try {
      await apiFetch('/auth/usuarios', { method: 'POST', body: JSON.stringify({ username: nuevoUsuario, password: nuevaClave }) });
      setNuevoUsuario('');
      setNuevaClave('');
      setMsgUsuario('✅ Usuario creado');
      cargarUsuarios();
      setTimeout(() => setMsgUsuario(''), 2000);
    } catch (e) { setMsgUsuario(e.message); }
    finally { setCreandoUsuario(false); }
  }

  async function cambiarClaveUsuario(id) {
    if (!claveNueva || claveNueva.length < 6) { setMsgUsuario('La contraseña debe tener al menos 6 caracteres'); return; }
    setGuardandoClave(true);
    setMsgUsuario('');
    try {
      await apiFetch(`/auth/usuarios/${id}/password`, { method: 'PUT', body: JSON.stringify({ password: claveNueva }) });
      setEditandoClaveId(null);
      setClaveNueva('');
      setMsgUsuario('✅ Contraseña actualizada');
      setTimeout(() => setMsgUsuario(''), 2000);
    } catch (e) { setMsgUsuario(e.message); }
    finally { setGuardandoClave(false); }
  }

  async function eliminarUsuario(u) {
    if (!confirm(`¿Eliminar el usuario "${u.username}"? No vas a poder deshacer esto.`)) return;
    setMsgUsuario('');
    try {
      await apiFetch(`/auth/usuarios/${u.id}`, { method: 'DELETE' });
      cargarUsuarios();
    } catch (e) { setMsgUsuario(e.message); }
  }

  async function guardar() {
    setGuardando(true);
    setMsg('');
    try {
      await apiFetch('/settings/whatsapp', { method: 'PUT', body: JSON.stringify({ link }) });
      await refresh();
      setMsg('✅ Link guardado');
      setTimeout(() => setMsg(''), 2000);
    } catch (e) { setMsg(e.message); }
    finally { setGuardando(false); }
  }

  async function guardarPago() {
    setGuardandoPago(true);
    setMsgPago('');
    try {
      await apiFetch('/settings/whatsapp-pago', { method: 'PUT', body: JSON.stringify({ link: linkPago }) });
      await refresh();
      setMsgPago('✅ Link guardado');
      setTimeout(() => setMsgPago(''), 2000);
    } catch (e) { setMsgPago(e.message); }
    finally { setGuardandoPago(false); }
  }

  async function guardarSubtitulo() {
    setGuardandoSubtitulo(true);
    setMsgSubtitulo('');
    try {
      await apiFetch('/settings/login-subtitle', { method: 'PUT', body: JSON.stringify({ mensaje: subtitulo }) });
      await refreshLogo();
      setMsgSubtitulo('✅ Mensaje guardado');
      setTimeout(() => setMsgSubtitulo(''), 2000);
    } catch (e) { setMsgSubtitulo(e.message); }
    finally { setGuardandoSubtitulo(false); }
  }

  function elegirLogo(e) {
    const f = e.target.files[0];
    setLogoFile(f || null);
    setLogoPreview(f ? URL.createObjectURL(f) : '');
  }

  async function subirLogo() {
    if (!logoFile) return;
    setSubiendoLogo(true);
    setMsgLogo('');
    try {
      const fd = new FormData();
      fd.append('logo', logoFile);
      await apiFetch('/settings/logo', { method: 'POST', body: fd });
      await refreshLogo();
      setLogoFile(null);
      setLogoPreview('');
      setMsgLogo('✅ Logo actualizado');
      setTimeout(() => setMsgLogo(''), 2000);
    } catch (e) { setMsgLogo(e.message); }
    finally { setSubiendoLogo(false); }
  }

  function elegirCartonFondo(e) {
    const f = e.target.files[0];
    setCartonFondoFile(f || null);
    setCartonFondoPreview(f ? URL.createObjectURL(f) : '');
  }

  async function subirCartonFondo() {
    if (!cartonFondoFile) return;
    setSubiendoCartonFondo(true);
    setMsgCartonFondo('');
    try {
      const fd = new FormData();
      fd.append('imagen', cartonFondoFile);
      await apiFetch('/settings/carton-fondo', { method: 'POST', body: fd });
      await refreshLogo();
      setCartonFondoFile(null);
      setCartonFondoPreview('');
      setMsgCartonFondo('✅ Imagen de fondo actualizada');
      setTimeout(() => setMsgCartonFondo(''), 2000);
    } catch (e) { setMsgCartonFondo(e.message); }
    finally { setSubiendoCartonFondo(false); }
  }

  async function eliminarCartonFondo() {
    if (!confirm('¿Quitar la imagen de fondo de los cartones? Vuelven al fondo del tema normal.')) return;
    setEliminandoCartonFondo(true);
    setMsgCartonFondo('');
    try {
      await apiFetch('/settings/carton-fondo', { method: 'DELETE' });
      await refreshLogo();
      setMsgCartonFondo('✅ Imagen de fondo eliminada');
      setTimeout(() => setMsgCartonFondo(''), 2000);
    } catch (e) { setMsgCartonFondo(e.message); }
    finally { setEliminandoCartonFondo(false); }
  }

  // --- Bot de WhatsApp: escucha el grupo y canta los números solo (ver
  // backend/whatsappBot.js). Estado en vivo por socket, igual que el resto
  // del admin -- así el QR aparece/desaparece sin tener que recargar.
  const [botEstado, setBotEstado] = useState({ conectado: false, conectando: false, qrDataUrl: null, numero: null, grupos: [], grupoSeleccionado: '' });
  const [grupoElegido, setGrupoElegido] = useState('');
  const [filtroGrupo, setFiltroGrupo] = useState('');
  const [recargandoGrupos, setRecargandoGrupos] = useState(false);
  async function recargarGruposBot() {
    setRecargandoGrupos(true);
    setMsgBot('');
    try {
      const d = await apiFetch('/settings/whatsapp-bot/grupos/recargar', { method: 'POST' });
      setBotEstado((prev) => ({ ...prev, grupos: d.grupos, gruposActualizados: d.gruposActualizados }));
      setMsgBot(`✅ Lista actualizada: ${d.grupos.length} grupo(s)`);
      setTimeout(() => setMsgBot(''), 3000);
    } catch (e) { setMsgBot(e.message); }
    finally { setRecargandoGrupos(false); }
  }
  const [guardandoGrupo, setGuardandoGrupo] = useState(false);
  const [msgBot, setMsgBot] = useState('');
  const [desconectandoBot, setDesconectandoBot] = useState(false);

  function aplicarEstadoBot(d) {
    setBotEstado(d);
    // No pisa lo que el admin ya venía eligiendo en el <Select> a mitad de
    // camino -- solo precarga la primera vez (grupoElegido todavía vacío).
    setGrupoElegido((prev) => prev || d.grupoSeleccionado || '');
  }
  // El estado del bot vive en el servidor: no depende de que esta página esté
  // abierta. Pero al minimizar o cambiar de app (p. ej. irse a WhatsApp) el
  // navegador del celular corta el socket y se pierden los eventos de ese
  // rato: al volver el panel mostraba un estado viejo ("Desconectado", un QR
  // vencido...) como si el bot se hubiera caído. Por eso se vuelve a pedir el
  // estado real al reconectar el socket, al volver a la pestaña y cada 15 s.
  useEffect(() => {
    const refrescar = () => apiFetch('/settings/whatsapp-bot/estado').then(aplicarEstadoBot).catch(() => {});
    refrescar();
    const alVolver = () => { if (!document.hidden) refrescar(); };
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('focus', refrescar);
    window.addEventListener('online', refrescar);
    const t = setInterval(() => { if (!document.hidden) refrescar(); }, 15000);
    socket.on('whatsapp-bot-estado', aplicarEstadoBot);
    socket.on('connect', refrescar);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('focus', refrescar);
      window.removeEventListener('online', refrescar);
      socket.off('whatsapp-bot-estado', aplicarEstadoBot);
      socket.off('connect', refrescar);
    };
  }, []);

  async function guardarGrupoBot() {
    setGuardandoGrupo(true);
    setMsgBot('');
    try {
      await apiFetch('/settings/whatsapp-bot/grupo', { method: 'PUT', body: JSON.stringify({ grupoId: grupoElegido }) });
      setMsgBot('✅ Grupo guardado');
      setTimeout(() => setMsgBot(''), 2000);
    } catch (e) { setMsgBot(e.message); }
    finally { setGuardandoGrupo(false); }
  }

  const [guardandoModo, setGuardandoModo] = useState(false);
  const [probandoBot, setProbandoBot] = useState(false);
  async function cambiarModoBot(modo) {
    setGuardandoModo(true);
    setMsgBot('');
    const modoAnterior = botEstado.modo || 'publicar';
    setBotEstado((prev) => ({ ...prev, modo })); // optimista
    try {
      await apiFetch('/settings/whatsapp-bot/modo', { method: 'PUT', body: JSON.stringify({ modo }) });
      setMsgBot('✅ Modo guardado');
      setTimeout(() => setMsgBot(''), 2000);
    } catch (e) { setBotEstado((prev) => ({ ...prev, modo: modoAnterior })); setMsgBot(e.message); }
    finally { setGuardandoModo(false); }
  }
  async function probarBot() {
    setProbandoBot(true);
    setMsgBot('');
    try {
      await apiFetch('/settings/whatsapp-bot/prueba', { method: 'POST' });
      setMsgBot('✅ Mensaje de prueba enviado al grupo');
      setTimeout(() => setMsgBot(''), 3000);
    } catch (e) { setMsgBot(e.message); }
    finally { setProbandoBot(false); }
  }

  async function reiniciarBot() {
    setDesconectandoBot(true);
    setMsgBot('');
    try {
      await apiFetch('/settings/whatsapp-bot/desconectar', { method: 'POST' });
    } catch (e) { setMsgBot(e.message); }
    finally { setDesconectandoBot(false); }
  }

  async function desconectarBot() {
    if (!confirm('¿Desconectar el bot de WhatsApp? Vas a tener que escanear un código QR nuevo para volver a conectarlo.')) return;
    setDesconectandoBot(true);
    setMsgBot('');
    try {
      await apiFetch('/settings/whatsapp-bot/desconectar', { method: 'POST' });
    } catch (e) { setMsgBot(e.message); }
    finally { setDesconectandoBot(false); }
  }

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-violet-100">Configuración</h2>

      {/* Categorías: antes esto era una sola lista larga de Cards, cada vez
          más incómoda de recorrer a medida que se suman funciones nuevas
          (ver Bot de WhatsApp). Se recuerda la última pestaña elegida entre
          sesiones (localStorage), igual que otras preferencias de vista de
          la app. */}
      <div className="flex flex-wrap gap-2">
        {CONFIG_CATEGORIAS.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setCategoriaConfig(c.key)}
            className={`px-3 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-1.5 ${
              categoriaConfig === c.key
                ? 'bg-gradient-to-r from-bingopurple to-bingoaccent text-white shadow-glow'
                : 'bg-slate-800/60 text-slate-400 hover:bg-slate-800'
            }`}
          >
            <span>{c.icon}</span>{c.label}
          </button>
        ))}
      </div>

      {categoriaConfig === 'general' && (
        <div className="space-y-6">
          <EnlacesDirectos />
          <Card className="space-y-3 max-w-xl">
            <div>
              <Label>Link del grupo de WhatsApp (cantar BINGO)</Label>
              <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://chat.whatsapp.com/xxxxxxxx" />
              <p className="text-xs text-slate-500 mt-1">Este botón aparece a los jugadores al ganar un BINGO, para que lo canten ahí.</p>
            </div>
            {msg && <div className="text-sm text-emerald-400">{msg}</div>}
            <Button disabled={guardando} onClick={guardar}>{guardando ? 'Guardando...' : 'Guardar'}</Button>
          </Card>

          <Card className="space-y-3 max-w-xl">
            <div>
              <Label>Link del grupo de pago</Label>
              <Input value={linkPago} onChange={(e) => setLinkPago(e.target.value)} placeholder="https://chat.whatsapp.com/xxxxxxxx" />
              <p className="text-xs text-slate-500 mt-1">Este botón aparece a los jugadores al comprar cartones, para que envíen el pago y el comprobante ahí.</p>
            </div>
            {msgPago && <div className="text-sm text-emerald-400">{msgPago}</div>}
            <Button disabled={guardandoPago} onClick={guardarPago}>{guardandoPago ? 'Guardando...' : 'Guardar'}</Button>
          </Card>

          <Card className="space-y-3 max-w-xl">
            <div>
              <Label>Mensaje bajo el logo (pantalla de acceso)</Label>
              <Input value={subtitulo} onChange={(e) => setSubtitulo(e.target.value)} placeholder="Compra tus cartones" />
              <p className="text-xs text-slate-500 mt-1">Aparece animado debajo del nombre, en la pantalla de acceso. Dejalo vacío para volver al mensaje por defecto.</p>
            </div>
            {msgSubtitulo && <div className="text-sm text-emerald-400">{msgSubtitulo}</div>}
            <Button disabled={guardandoSubtitulo} onClick={guardarSubtitulo}>{guardandoSubtitulo ? 'Guardando...' : 'Guardar'}</Button>
          </Card>

          <Card className="space-y-3 max-w-xl">
            <div>
              <Label>Logo del sitio</Label>
              <p className="text-xs text-slate-500 mb-2">Se muestra en la pantalla de acceso, en el menú lateral y en el centro (LIBRE) de todos los cartones.</p>
              <div className="flex items-center gap-4">
                <img src={logoPreview || logoUrl || 'logo.png'} alt="Logo actual" className="w-16 h-16 rounded-full object-cover border-2 border-bingoaccent shrink-0" />
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={elegirLogo} className="text-sm text-slate-300" />
              </div>
            </div>
            {msgLogo && <div className="text-sm text-emerald-400">{msgLogo}</div>}
            <Button disabled={!logoFile || subiendoLogo} onClick={subirLogo}>{subiendoLogo ? 'Subiendo...' : 'Subir logo'}</Button>
          </Card>
        </div>
      )}

      {categoriaConfig === 'cartones' && (
        <div className="space-y-6">
          <TemaCartonPicker />
          <FormaCartonPicker />
          <Card className="space-y-3 max-w-xl">
            <div>
              <Label>Imagen de fondo del cartón</Label>
              <p className="text-xs text-slate-500 mb-2">Se muestra de fondo en todos los cartones, detrás de la grilla de números. Opcional -- sin imagen, usa el fondo del tema visual de siempre.</p>
              {cartonFondoPreview || cartonFondoUrl ? (
                <img src={cartonFondoPreview || cartonFondoUrl} alt="Fondo actual del cartón" className="w-full max-w-xs h-32 rounded-lg object-cover border-2 border-bingoaccent mb-2" />
              ) : (
                <div className="w-full max-w-xs h-32 rounded-lg border-2 border-dashed border-slate-700 flex items-center justify-center text-xs text-slate-500 mb-2">Sin imagen de fondo</div>
              )}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={elegirCartonFondo} className="text-sm text-slate-300" />
            </div>
            {msgCartonFondo && <div className="text-sm text-emerald-400">{msgCartonFondo}</div>}
            <div className="flex gap-2">
              <Button disabled={!cartonFondoFile || subiendoCartonFondo} onClick={subirCartonFondo}>{subiendoCartonFondo ? 'Subiendo...' : 'Subir imagen'}</Button>
              {cartonFondoUrl && (
                <Button variant="danger" disabled={eliminandoCartonFondo} onClick={eliminarCartonFondo}>{eliminandoCartonFondo ? 'Eliminando...' : 'Eliminar imagen'}</Button>
              )}
            </div>
          </Card>
          <BloqueoCartonesToggle />
          <BloqueoBolillasToggle />
          <FigurasSistemaConfig />
          <LiberacionPendientesConfig />
          <RecordatorioPagoConfig />
        </div>
      )}

      {categoriaConfig === 'sorteador' && (
        <div className="space-y-6">
          <SorteadorRitmoConfig />
        </div>
      )}

      {categoriaConfig === 'bancarios' && (
        <div className="space-y-6">
          <PagoMovilConfig />
        </div>
      )}

      {categoriaConfig === 'sonido' && (
        <div className="space-y-6">
          <AdminSonido />
        </div>
      )}

      {categoriaConfig === 'bot' && (
        <div className="space-y-6">
          <Card className="space-y-3 max-w-xl">
            <div className="flex items-center justify-between gap-2">
              <Label>🤖 Bot de WhatsApp</Label>
              <Badge tone={botEstado.conectado ? 'green' : 'yellow'}>
                {botEstado.conectado ? 'Conectado' : botEstado.conectando ? 'Conectando...' : 'Desconectado'}
              </Badge>
            </div>
            <p className="text-xs text-slate-500">
              Conecta el WhatsApp que ya está en el grupo del bingo y elige en qué dirección trabaja.
            </p>
            <div className="grid gap-2">
              {[
                { k: 'publicar', t: '📤 Publicar en el grupo', d: 'Cada número que marques en el panel del sorteo se publica solo en el grupo (ej. "🎱 B-7"). Si lo deshaces, avisa la corrección.' },
                { k: 'leer', t: '📥 Leer del grupo', d: 'Al revés: cuando cantes un número en el grupo con su letra (ej. "B2", "N-32"), el bot lo marca solo en la app.' },
              ].map((o) => (
                <button
                  key={o.k}
                  type="button"
                  disabled={guardandoModo}
                  onClick={() => (botEstado.modo || 'publicar') !== o.k && cambiarModoBot(o.k)}
                  className={`text-left rounded-xl border-2 px-3 py-2.5 transition ${(botEstado.modo || 'publicar') === o.k ? 'border-bingoaccent bg-bingopurple/20' : 'border-slate-700 hover:border-slate-500 bg-slate-800/40'}`}
                >
                  <div className="font-bold text-slate-100 text-sm">{(botEstado.modo || 'publicar') === o.k ? '✅ ' : ''}{o.t}</div>
                  <div className="text-xs text-slate-400 mt-0.5">{o.d}</div>
                </button>
              ))}
            </div>
            {!botEstado.conectado && botEstado.qrDataUrl && (
              <div className="flex flex-col items-center gap-2 bg-slate-800/60 border border-slate-700 rounded-lg p-4">
                <img src={botEstado.qrDataUrl} alt="Código QR para vincular WhatsApp" className="w-48 h-48 rounded-lg bg-white p-2" />
                <p className="text-xs text-slate-400 text-center">
                  Escanealo desde la WhatsApp: Ajustes → Dispositivos vinculados → Vincular un dispositivo.
                </p>
              </div>
            )}
            {!botEstado.conectado && !botEstado.qrDataUrl && (
              <div className="space-y-2">
                <p className="text-sm text-slate-500">{botEstado.conectando ? 'Generando código QR...' : 'Esperando conexión con WhatsApp...'}</p>
                {botEstado.ultimoCorte && (
                  <p className="text-xs text-amber-300/90">
                    Último intento falló{botEstado.ultimoCorte.codigo ? ` (código ${botEstado.ultimoCorte.codigo})` : ''}{botEstado.ultimoCorte.motivo ? `: ${botEstado.ultimoCorte.motivo}` : ''}. El servidor sigue reintentando solo; si no aparece el QR en un minuto, toca «Reiniciar conexión».
                  </p>
                )}
              </div>
            )}
            {botEstado.conectado && (
              <>
                <p className="text-sm text-slate-300">Conectado como <b className="text-slate-100">{botEstado.numero}</b></p>
                <p className="text-[11px] text-slate-400">
                  {botEstado.ultimaPublicacion ? `Última publicación al grupo: ${((iso) => { const sg = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return sg < 60 ? `hace ${sg} s` : sg < 3600 ? `hace ${Math.round(sg / 60)} min` : `hace ${Math.round(sg / 3600)} h`; })(botEstado.ultimaPublicacion)}` : 'Aún no ha publicado nada desde que se conectó'} · {botEstado.ultimoRecibido ? `Último mensaje recibido: ${((iso) => { const sg = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return sg < 60 ? `hace ${sg} s` : sg < 3600 ? `hace ${Math.round(sg / 60)} min` : `hace ${Math.round(sg / 3600)} h`; })(botEstado.ultimoRecibido)}` : 'Aún no ha recibido mensajes'}
                  {botEstado.sinDescifrar ? ` · ⚠️ ${botEstado.sinDescifrar} mensaje(s) del grupo sin poder descifrar` : ''}
                </p>
                <div>
                  <Label>{(botEstado.modo || 'publicar') === 'leer' ? 'Grupo a escuchar' : 'Grupo donde publicar'}</Label>
                  {/* Salen TODOS los grupos de la cuenta (sin límite), en orden alfabético, con buscador. */}
                  <div className="flex gap-2 mb-2">
                    <Input value={filtroGrupo} onChange={(e) => setFiltroGrupo(e.target.value)} placeholder={`Buscar entre ${botEstado.grupos.length} grupo(s)...`} />
                    <Button variant="ghost" disabled={recargandoGrupos} onClick={recargarGruposBot}>{recargandoGrupos ? 'Actualizando...' : '🔄 Actualizar lista'}</Button>
                  </div>
                  <Select value={grupoElegido} onChange={(e) => setGrupoElegido(e.target.value)}>
                    <option value="">Elige un grupo...</option>
                    {[...botEstado.grupos]
                      .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' }))
                      .filter((g) => !filtroGrupo.trim() || normalizarNombre(g.nombre || '').includes(normalizarNombre(filtroGrupo)) || g.id === grupoElegido)
                      .map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
                  </Select>
                  <p className="text-[11px] text-slate-500 mt-1">¿No aparece el grupo? Revisa que este número de WhatsApp sea miembro del grupo y toca «Actualizar lista».</p>
                </div>
              </>
            )}
            {msgBot && <div className="text-sm text-emerald-400">{msgBot}</div>}
            <div className="flex gap-2">
              {botEstado.conectado && (
                <Button disabled={guardandoGrupo || !grupoElegido} onClick={guardarGrupoBot}>{guardandoGrupo ? 'Guardando...' : 'Guardar grupo'}</Button>
              )}
              {botEstado.conectado && (botEstado.modo || 'publicar') === 'publicar' && botEstado.grupoSeleccionado && (
                <Button variant="ghost" disabled={probandoBot} onClick={probarBot}>{probandoBot ? 'Enviando...' : '✉️ Enviar prueba'}</Button>
              )}
              {(botEstado.conectado || botEstado.qrDataUrl) && (
                <Button variant="danger" disabled={desconectandoBot} onClick={desconectarBot}>{desconectandoBot ? 'Desconectando...' : 'Desconectar'}</Button>
              )}
              {/* Sin QR ni conexión el bot puede quedarse trabado: este botón borra la sesión y empieza de cero para pedir un QR nuevo. */}
              {!botEstado.conectado && !botEstado.qrDataUrl && (
                <Button variant="ghost" disabled={desconectandoBot} onClick={reiniciarBot}>{desconectandoBot ? 'Reiniciando...' : '🔄 Reiniciar conexión'}</Button>
              )}
            </div>
          </Card>
        </div>
      )}

      {categoriaConfig === 'usuarios' && (
        <div className="space-y-6">
          <Card className="space-y-3 max-w-xl">
            <Label>Usuarios administradores</Label>
            <div className="space-y-2">
              {usuarios.map((u) => (
                <div key={u.id} className="bg-slate-800/40 rounded-lg px-3 py-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone="gray">{u.username}{u.id === user.id ? ' (vos)' : ''}</Badge>
                    <div className="flex gap-1.5">
                      <Button variant="ghost" className="!px-2 !py-1 !text-xs" onClick={() => { setEditandoClaveId(editandoClaveId === u.id ? null : u.id); setClaveNueva(''); }}>🔑 Cambiar clave</Button>
                      <Button
                        variant="danger"
                        className="!px-2 !py-1 !text-xs"
                        disabled={u.id === user.id || usuarios.length <= 1}
                        onClick={() => eliminarUsuario(u)}
                      >🗑️ Eliminar</Button>
                    </div>
                  </div>
                  {editandoClaveId === u.id && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        className="flex-1 min-w-[160px]"
                        value={claveNueva}
                        onChange={(e) => setClaveNueva(e.target.value)}
                        type="password"
                        placeholder="Nueva contraseña (mín. 6 caracteres)"
                      />
                      <Button variant="success" className="!px-3 !py-1.5 !text-xs" disabled={guardandoClave} onClick={() => cambiarClaveUsuario(u.id)}>
                        {guardandoClave ? 'Guardando...' : 'Guardar'}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <Input value={nuevoUsuario} onChange={(e) => setNuevoUsuario(e.target.value)} placeholder="Nombre de usuario" />
              <Input value={nuevaClave} onChange={(e) => setNuevaClave(e.target.value)} type="password" placeholder="Contraseña (mín. 6 caracteres)" />
            </div>
            {msgUsuario && <div className={`text-sm ${msgUsuario.startsWith('✅') ? 'text-emerald-400' : 'text-red-400'}`}>{msgUsuario}</div>}
            <Button disabled={!nuevoUsuario || !nuevaClave || creandoUsuario} onClick={crearUsuario}>{creandoUsuario ? 'Creando...' : '+ Crear usuario admin'}</Button>
          </Card>
        </div>
      )}
    </div>
  );
}
// ===========================================================================
// REGISTRO DE ACTIVIDAD (auditoría) — ver backend/logActividad.js
// ===========================================================================
const LOG_CATEGORIAS = [
  { key: 'login', label: 'Inicio de sesión', icon: '🔑' },
  { key: 'cartones', label: 'Cartones y Jugadores', icon: '🎫' },
  { key: 'sorteos', label: 'Sorteos', icon: '🎯' },
  { key: 'ventas', label: 'Ventas', icon: '💹' },
  { key: 'usuarios', label: 'Usuarios y Accesos', icon: '👤' },
  { key: 'configuracion', label: 'Configuración', icon: '⚙️' },
];

function AdminActividad() {
  const [categoria, setCategoria] = useState('');
  const [logs, setLogs] = useState([]);
  const [conteos, setConteos] = useState({});
  const [limit, setLimit] = useState(300);
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    const qs = new URLSearchParams({ limit });
    if (categoria) qs.set('categoria', categoria);
    apiFetch('/logs?' + qs.toString())
      .then((d) => { setLogs(d.logs); setConteos(d.conteos); })
      .finally(() => setLoading(false));
  }
  useEffect(load, [categoria, limit]);

  const catActiva = LOG_CATEGORIAS.find((c) => c.key === categoria);

  async function limpiar() {
    const texto = catActiva
      ? `¿Eliminar el registro de "${catActiva.label}"? Esta acción no se puede deshacer.`
      : '¿Eliminar TODO el registro de actividad? Esta acción no se puede deshacer.';
    if (!confirm(texto)) return;
    await apiFetch('/logs' + (categoria ? '?categoria=' + categoria : ''), { method: 'DELETE' });
    setLimit(300);
    load();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-violet-100">Registro de Actividad</h2>
          <p className="text-sm text-slate-400">Quién hizo qué y cuándo — apartados, pagos, sorteos, usuarios y configuración.</p>
        </div>
        <Button variant="danger" onClick={limpiar}>🗑️ Limpiar {catActiva ? `"${catActiva.label}"` : 'todo'}</Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setCategoria('')}
          className={`text-xs px-3 py-1.5 rounded-full border transition ${!categoria ? 'bg-bingopurple/30 border-bingopurple/50 text-violet-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
        >
          Todos ({conteos.total || 0})
        </button>
        {LOG_CATEGORIAS.map((c) => (
          <button
            key={c.key}
            onClick={() => setCategoria(c.key)}
            className={`text-xs px-3 py-1.5 rounded-full border transition ${categoria === c.key ? 'bg-bingopurple/30 border-bingopurple/50 text-violet-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
          >
            {c.icon} {c.label} ({conteos[c.key] || 0})
          </button>
        ))}
      </div>

      <Card>
        {loading ? <Spinner /> : (
          <>
            <div className="space-y-2">
              {logs.map((l) => {
                const cat = LOG_CATEGORIAS.find((c) => c.key === l.categoria);
                return (
                  <div key={l.id} className="flex flex-wrap items-start gap-2 sm:gap-3 border-b border-slate-800/60 pb-2 last:border-0">
                    <span className="text-xs text-slate-500 whitespace-nowrap">{l.created_at}</span>
                    <Badge>{cat?.icon || '📋'} {cat?.label || l.categoria}</Badge>
                    <div className="flex-1 min-w-[160px]">
                      <div className="text-sm"><b>{l.usuario_nombre || 'Sistema'}</b> — {l.accion}</div>
                      {l.detalle && <div className="text-xs text-slate-400">{l.detalle}</div>}
                    </div>
                  </div>
                );
              })}
              {!logs.length && <p className="text-center text-slate-500 py-8">Sin actividad registrada.</p>}
            </div>
            {logs.length >= limit && (
              <div className="text-center mt-4">
                <Button variant="ghost" onClick={() => setLimit((n) => n + 200)}>Cargar más</Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PAGO MÓVIL CON COMPROBANTE (jugador) + VERIFICACIÓN (admin) + VISTA PREVIA DE CARTONES
// ---------------------------------------------------------------------------
function formatoMMSS(seg) {
  const s = Math.max(0, Math.floor(seg));
  // Un sorteo para dentro de un mes da días para pagar: se muestra en días y horas, no en minutos.
  if (s >= 86400) { const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); return `${d} ${d === 1 ? 'día' : 'días'}${h ? ` y ${h} h` : ''}`; }
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
// «43200» minutos -> «30 días», para mostrarle al admin el tiempo para pagar de un sorteo.
function textoMinutosPago(m) {
  const n = Number(m) || 0;
  if (n >= 1440 && n % 1440 === 0) return `${n / 1440} ${n / 1440 === 1 ? 'día' : 'días'}`;
  if (n >= 60 && n % 60 === 0) return `${n / 60} ${n / 60 === 1 ? 'hora' : 'horas'}`;
  return `${n} min`;
}

// Tras apartar: datos de pago móvil + cuenta regresiva + comprobante OBLIGATORIO. Si no llega a
// tiempo, las cartas se liberan solas; con el comprobante quedan a su nombre "en revisión" y solo
// el administrador las verifica.
function PagoMovilModal({ venta, onClose, onEnviado, onVerCartones, onCancelada }) {
  const [datos, setDatos] = useState(null);
  const [archivo, setArchivo] = useState(null);
  const [referencia, setReferencia] = useState(''); // últimos 4 dígitos de la referencia del pago móvil
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [enviado, setEnviado] = useState(!!venta.enRevision);
  const [copiado, setCopiado] = useState('');
  const [cancelando, setCancelando] = useState(false);
  const venceRef = useRef(Date.now() + (venta.segRestantes ?? 300) * 1000);
  const [restante, setRestante] = useState(() => Math.max(0, Math.floor((venceRef.current - Date.now()) / 1000)));
  const vencido = !enviado && restante <= 0;

  useEffect(() => { apiFetch('/settings/pago-movil').then(setDatos).catch(() => {}); }, []);
  // Si el administrador verifica el pago (o pone las cartas como pagadas) mientras esta ventana está abierta, se cierra sola
  // en vez de seguir contando el tiempo o mostrar "se acabó el tiempo"; el aviso "¡Pago verificado!" sale enseguida
  // (ver AvisosCompra, que escucha el mismo evento).
  useEffect(() => {
    const on = (p) => { if (p && p.ventaId === venta.id && p.resultado === 'verificada') onClose(); };
    socket.on('compra-resuelta', on);
    return () => socket.off('compra-resuelta', on);
  }, [venta.id]);
  useEffect(() => {
    if (enviado) return undefined;
    const t = setInterval(() => setRestante(Math.max(0, Math.floor((venceRef.current - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [enviado]);

  function copiar(clave, texto) {
    const listo = () => { setCopiado(clave); setTimeout(() => setCopiado(''), clave === 'todo' ? 2500 : 1500); };
    // Respaldo para navegadores sin portapapeles moderno (algunos celulares / navegadores dentro de apps).
    const respaldo = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = texto; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); listo();
      } catch (e) { /* no se pudo copiar */ }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(listo, respaldo);
      else respaldo();
    } catch (e) { respaldo(); }
  }

  async function enviar() {
    if (!archivo || enviando) return;
    setEnviando(true);
    setError('');
    try {
      await subirComprobante(`/ventas/${venta.id}/comprobante`, archivo, {}, setError); // ya no se pide la referencia: basta el capture del pago
      setEnviado(true);
      if (onEnviado) onEnviado();
    } catch (e) { setError(e.message); }
    setEnviando(false);
  }

  // El jugador se arrepiente: libera sus cartas (solo antes de enviar el comprobante).
  async function cancelarCompra() {
    if (cancelando || !confirm('¿Cancelar la compra? Tus cartas se liberan y otra persona podrá tomarlas.')) return;
    setCancelando(true);
    setError('');
    try {
      await apiFetch(`/ventas/${venta.id}/cancelar`, { method: 'POST' });
      if (onCancelada) onCancelada();
      onClose();
    } catch (e) { setError(e.message); setCancelando(false); }
  }

  const filas = datos ? [['Banco', datos.banco, true], ['Teléfono', datos.telefono, true], ['Cédula', datos.cedula, true], ['Titular', datos.titular, false]].filter(([, v]) => v) : [];
  const urgente = !enviado && restante <= 60;
  const montoCopia = (Number(venta.monto) || 0).toFixed(2).replace('.', ',');
  // "Copiar todos los datos": banco, teléfono, cédula, titular y monto en un solo texto, para pegarlo en la app del banco o en notas.
  const textoTodo = [
    ...['Banco', 'Teléfono', 'Cédula', 'Titular'].map((k) => filas.find((x) => x[0] === k)).filter(Boolean).map(([k, v]) => `${k}: ${v}`),
    `Monto: ${montoCopia}`,
  ].join('\n');
  const puedeEnviar = !!archivo && !enviando;
  // Pasos para que nadie se quede a medias: 1 pagar → 2 subir el capture → 3 tocar «Reservar mis cartones».
  const paso = !archivo ? 2 : 3;
  function cerrarSeguro() {
    if (archivo && !enviado && !enviando && !vencido && !confirm('⚠️ Ya subiste tu capture pero TODAVÍA NO tocaste «Reservar mis cartones».\n\nSi sales ahora, tus cartones NO quedan reservados y se liberan.\n\n¿Salir de todas formas?')) return;
    onClose();
  }
  useEffect(() => {
    if (!archivo || enviado) return undefined;
    const avisar = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [archivo, enviado]);
  const iconoCopiar = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
  const celda = (clave, valor, copiable, textoCopia) => (
    <div key={clave} className="min-w-0">
      <div className="text-xs font-bold" style={{ color: '#6b7280' }}>{clave}</div>
      <div className="flex items-center justify-between gap-1">
        <span className="text-base font-semibold truncate" style={{ color: '#222' }}>{valor}</span>
        {copiable && (
          <button type="button" onClick={() => copiar(clave, textoCopia || valor)} aria-label={`Copiar ${clave}`} className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#f3f4f6' }}>
            {copiado === clave ? '✓' : iconoCopiar}
          </button>
        )}
      </div>
    </div>
  );
  const pie = enviado ? (
    <button type="button" className="w-full rounded-lg py-3 text-base font-black uppercase" style={{ background: 'linear-gradient(135deg, #6d3df5 0%, #3b63f0 100%)', color: '#fff' }} onClick={onVerCartones || onClose}>Ver mis cartones</button>
  ) : vencido ? (
    <button type="button" className="w-full rounded-lg py-3 text-base font-black uppercase" style={{ background: 'linear-gradient(135deg, #6d3df5 0%, #3b63f0 100%)', color: '#fff' }} onClick={onClose}>Entendido</button>
  ) : (
    <button type="button" disabled={!puedeEnviar} onClick={enviar} className={`w-full rounded-lg py-3 text-base font-black uppercase text-white ${puedeEnviar ? 'btn-reservar-pulso' : ''}`} style={{ background: puedeEnviar ? 'linear-gradient(135deg, #059669 0%, #10b981 100%)' : '#9ca3af', opacity: puedeEnviar || enviando ? 1 : 0.85 }}>
      {enviando ? 'Enviando…' : puedeEnviar ? '👉 ' + (!archivo ? 'Primero sube tu capture' : 'Reservar mis cartones') : (!archivo ? 'Primero sube tu capture' : 'Reservar mis cartones')}
    </button>
  );

  return (
    <ModalCompra onClose={cerrarSeguro} pie={pie}>
      {enviado ? (
        <div className="rounded-lg px-3 py-3 text-base" style={{ background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46' }}>
          <span className="block text-center text-4xl mb-1" aria-hidden="true">🎉</span>
          <span className="block text-center text-lg mb-1"><b>¡Listo! Tus cartones quedaron reservados</b></span>
          ✅ <b>¡Recibimos tu comprobante!</b> Tus cartones ya están a tu nombre y quedan <b>en revisión</b>: el administrador verificará el pago y se confirmarán solos.
        </div>
      ) : vencido ? (
        <div className="rounded-lg px-3 py-3 text-base" style={{ background: '#fef2f2', border: '1px solid #fca5a5', color: '#991b1b' }}>
          ⏰ <b>Se acabó el tiempo</b> y los cartones se liberaron para otras personas. Si todavía los quieres, vuelve a apartarlos.
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-1 mb-2 text-center" style={{ fontSize: 11, fontWeight: 800 }}>
            {[[1, 'Paga'], [2, 'Sube tu capture'], [3, 'Toca «Reservar»']].map(([n, t]) => (
              <div key={n} className="flex-1 rounded-lg px-1 py-1.5" style={{ background: n === paso ? '#ecfdf5' : n < paso ? '#f3f4f6' : '#f9fafb', border: '2px solid ' + (n === paso ? '#10b981' : '#e5e7eb'), color: n === paso ? '#065f46' : '#6b7280' }}>
                {n < paso ? '✔' : n + '.'} {t}
              </div>
            ))}
          </div>
          {venta.sumada && (
            <div className="rounded-lg px-3 py-2 mb-2 text-sm" style={{ background: '#eff6ff', border: '1px solid #93c5fd', color: '#1e3a8a' }}>
              ➕ Sumamos tus cartas nuevas a tu compra pendiente. <b>Tu compra actualizada:</b>
              {venta.previas && venta.previas.length > 0 && venta.nuevas && venta.nuevas.length > 0
                ? <> carta(s) {venta.previas.join(', ')} (que ya tenías apartadas, Bs {Number(venta.montoPrevio || 0).toFixed(2)}) + carta(s) {venta.nuevas.join(', ')} (nuevas, Bs {Number(venta.montoNuevo || 0).toFixed(2)}) = <b>Bs {Number(venta.monto || 0).toFixed(2)} en total</b>.</>
                : <> carta(s) {(venta.cartas || []).join(', ')} = <b>Bs {Number(venta.monto || 0).toFixed(2)} en total</b>.</>}
              {' '}Paga el total de una sola vez; el tiempo para pagar se reinició.
            </div>
          )}
          <p className="flex items-center gap-2 text-base" style={{ color: urgente ? '#dc2626' : '#222' }}>
            <span aria-hidden="true">🕒</span><span>Tienes <b>{formatoMMSS(restante)}</b> para pagar el <b>monto exacto</b>.</span>
          </p>
          <div className="grid grid-cols-2 gap-x-3 py-1 mt-1" style={{ borderBottom: '1px solid #f1f1f1' }}>
            {celda('Monto exacto', money(venta.monto), true, montoCopia)}
            {celda('Cartones', (venta.cartas || []).join(', '), false)}
          </div>
          {!datos && <div className="text-sm text-gray-500 py-2">Cargando datos…</div>}
          {datos && !filas.length && <div className="text-sm py-2" style={{ color: '#b45309' }}>El administrador aún no configuró los datos de pago. Pídelos por el grupo de WhatsApp.</div>}
          {filas.length > 0 && (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 py-1" style={{ borderBottom: '1px solid #f1f1f1' }}>
              {['Banco', 'Titular', 'Teléfono', 'Cédula'].map((k) => filas.find((x) => x[0] === k)).filter(Boolean).map(([k, v, c]) => celda(k, v, c))}
            </div>
          )}
          {filas.length > 0 && (
            <button
              type="button" onClick={() => copiar('todo', textoTodo)}
              className="w-full mt-2 rounded-lg py-2.5 flex items-center justify-center gap-2 font-black text-base active:scale-[.99]"
              style={copiado === 'todo' ? { background: '#ecfdf5', color: '#065f46', border: '2px solid #6ee7b7' } : { background: '#fff7d6', color: '#1a1262', border: '2px solid #f5c542' }}
            >
              {copiado === 'todo' ? '✅ ¡Datos copiados!' : <>{iconoCopiar}<span>Copiar todos los datos</span></>}
            </button>
          )}
          {datos && datos.notas && <div className="text-xs whitespace-pre-line py-1" style={{ color: '#6b7280' }}>{datos.notas}</div>}

          <div className="mt-2">
            <div>
              <span className="block font-bold text-sm mb-1">Comprobante de pago:</span>
              <label className="w-full rounded-lg py-2 px-2 flex items-center justify-center gap-1.5 font-bold text-sm cursor-pointer active:scale-[.99]" style={{ background: 'linear-gradient(135deg, #6d3df5 0%, #3b63f0 100%)', color: '#fff', minHeight: 42 }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d="M12 16V4" /><path d="M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
                <span className="truncate">{archivo ? archivo.name : 'Subir capture'}</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { setArchivo(e.target.files && e.target.files[0] ? e.target.files[0] : null); setError(''); }} />
              </label>
              <label className="block text-center text-xs underline cursor-pointer mt-1" style={{ color: '#6b7280' }}>
                ¿Tu comprobante es un PDF? Toca aquí
                <input type="file" accept="application/pdf" className="hidden" onChange={(e) => { setArchivo(e.target.files && e.target.files[0] ? e.target.files[0] : null); setError(''); }} />
              </label>
            </div>
          </div>
          {archivo && !enviando && (
            <div className="mt-2 rounded-lg px-3 py-2 text-sm pop-in" style={{ background: '#ecfdf5', border: '2px solid #34d399', color: '#065f46' }}>
              ✅ <b>Capture cargado.</b> <b>¡Falta el último paso!</b> Toca el botón verde <b>«Reservar mis cartones»</b> de abajo para enviarlo. <u>Si sales sin tocarlo, tus cartones NO quedan reservados.</u>
            </div>
          )}
          {error && <div className="text-sm font-bold mt-2" style={{ color: '#dc2626' }}>{error}</div>}
          {venta.piePagina && <div className="text-xs whitespace-pre-line mt-2 rounded-lg px-3 py-1.5" style={{ background: '#f3f4f6', color: '#444' }}>{venta.piePagina}</div>}
          <div className="mt-2 flex items-center justify-between gap-2">
            <WhatsAppButton className="!py-1.5 !px-3 !text-xs" />
            <button type="button" disabled={cancelando || enviando} onClick={cancelarCompra} className="text-xs font-bold underline py-0.5 disabled:opacity-40" style={{ color: '#dc2626' }}>{cancelando ? 'Cancelando…' : '✖ Me arrepentí, cancelar la compra'}</button>
          </div>
        </>
      )}
    </ModalCompra>
  );
}

// ---------------------------------------------------------------------------
// PROCESO DE COMPRA (estilo robertysuyin.com): tarjeta de inicio (cantidad, nombre, WhatsApp) -> ventana "Proceso de
// compra" para elegir los cartones -> ventana de pago con cuenta regresiva (PagoMovilModal, mismo estilo).
// ---------------------------------------------------------------------------
// Ventana clara con encabezado naranja. `pie` queda fijo abajo (botón principal); el cuerpo hace scroll.
function ModalCompra({ onClose, children, pie }) {
  return (
    <div className="modal-compra-fondo fixed inset-x-0 top-0 z-50 flex items-center justify-center p-2" style={{ background: 'rgba(0,0,0,.72)' }}>
      <div className="modal-compra-caja relative w-full bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col pop-in" style={{ maxWidth: 460, color: '#222', fontFamily: 'Roboto, Arial, Helvetica, sans-serif' }}>
        <div className="flex items-center justify-between px-4 py-2.5 text-white" style={{ background: 'linear-gradient(135deg, #6d3df5 0%, #3b63f0 100%)' }}>
          <h3 className="font-bold text-xl leading-tight">Proceso de compra</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="text-white text-3xl leading-none px-1">&times;</button>
        </div>
        <div className="overflow-y-auto px-4 py-3 flex-1">{children}</div>
        {pie ? <div className="px-4 py-2 bg-white" style={{ borderTop: '1px solid #e5e7eb' }}>{pie}</div> : null}
      </div>
    </div>
  );
}

// Tarjeta de inicio: nombre del sorteo, costo, disponibles, cantidad (– 1 +), total, nombre, WhatsApp y COMPRAR CARTONES.
// Con `soloLectura` (jugador que ya entró) el nombre y el WhatsApp se muestran sin poder editarse.
function TarjetaCompra({ sorteo, disponibles, agotado, cantidad, setCantidad, nombre, setNombre, telefono, setTelefono, paisId, setPaisId, soloLectura, onSubmit, cargando, error }) {
  const esCombo = sorteo.tipo_venta > 1;
  const palabra = esCombo ? 'combos' : 'cartones';
  const maxCantidad = Math.max(disponibles, 1);
  const cant = Math.min(Math.max(parseInt(cantidad, 10) || 1, 1), maxCantidad);
  const pais = PAISES.find((x) => x.id === paisId) || PAISES[0];
  const total = +(sorteo.costo * cant).toFixed(2);
  const cambiar = (n) => setCantidad(Math.min(Math.max(n, 1), maxCantidad));
  // Sin cartones libres: se avisa claramente en vez de dejar un formulario que no se puede usar.
  if (agotado) {
    return (
      <div>
        <div className="text-center space-y-3 mb-4">
          <h1 className="text-3xl sm:text-4xl font-black text-white uppercase tracking-tight leading-tight">{sorteo.nombre || '¡Sorteo de hoy!'}</h1>
        </div>
        <div className="rounded-xl overflow-hidden shadow-lg">
          <div className="text-white text-center font-black text-2xl py-4" style={{ background: '#dc2626' }}>🚫 ¡CARTONES AGOTADOS!</div>
          <div className="panel-naranja p-5 space-y-4 text-center">
            <p className="text-black font-black text-xl leading-snug">Ya se vendieron {esCombo ? 'todos los combos' : 'todos los cartones'} de este sorteo.</p>
            <p className="text-black/80 font-bold text-base">Únete al grupo de WhatsApp para enterarte del próximo sorteo.</p>
            <WhatsAppButton className="w-full" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit}>
      <div className="text-center space-y-3 mb-4">
        <h1 className="text-3xl sm:text-4xl font-black text-white uppercase tracking-tight leading-tight">{sorteo.nombre || '¡Sorteo de hoy!'}</h1>
        <div className="inline-flex items-center gap-2 bg-white text-black font-black rounded-full px-5 py-2.5 text-lg shadow-lg">
          🎫 Costo {esCombo ? `del combo x${sorteo.tipo_venta}` : 'del cartón'}: {money(sorteo.costo)}
        </div>
      </div>
      <div className="rounded-xl overflow-hidden shadow-lg">
        <div className="bg-bingoaccent text-black text-center font-black text-xl py-3">Disponibles: {disponibles}</div>
        <div className="panel-naranja p-5 space-y-4">
          <div>
            <div className="text-black font-black text-lg text-center mb-2">Cantidad de {palabra}:</div>
            <div className="flex items-center justify-center gap-3">
              <button type="button" onClick={() => cambiar(cant - 1)} className="w-14 h-14 rounded-2xl bg-crema text-black text-3xl font-black active:scale-95">−</button>
              <input
                type="number" inputMode="numeric" min="1" max={maxCantidad} value={cantidad}
                onChange={(e) => setCantidad(e.target.value === '' ? '' : Math.min(Math.max(parseInt(e.target.value, 10) || 1, 1), maxCantidad))}
                onBlur={() => setCantidad(cant)}
                className="w-24 h-14 rounded-2xl bg-white text-black text-center text-2xl font-black outline-none focus:ring-4 focus:ring-bingoaccent"
              />
              <button type="button" onClick={() => cambiar(cant + 1)} className="w-14 h-14 rounded-2xl bg-crema text-black text-3xl font-black active:scale-95">+</button>
            </div>
          </div>
          <div className="text-center">
            <div className="text-white/90 text-lg">Total a pagar:</div>
            <div className="text-4xl sm:text-5xl font-black leading-tight" style={{ color: '#1a1262' }}>{money(total)}</div>
          </div>
          <div>
            <label className="block text-black font-black text-lg mb-2">Nombre completo:</label>
            <input
              className="campo-xl" autoComplete="name" value={nombre} readOnly={soloLectura}
              onChange={(e) => setNombre && setNombre(e.target.value)} placeholder="Nombre y apellido"
              style={soloLectura ? { opacity: 0.85 } : undefined}
            />
          </div>
          <div>
            <label className="block text-black font-black text-lg mb-2">Número de WhatsApp:</label>
            {soloLectura ? (
              <input className="campo-xl" value={telefono} readOnly style={{ opacity: 0.85 }} />
            ) : (
              <div className="flex items-stretch">
                <label className="campo-xl !w-auto !rounded-r-none !border-r-0 relative flex items-center gap-2 shrink-0 bg-slate-100 cursor-pointer" title="Elige tu país">
                  <span aria-hidden="true">{pais.bandera}</span><span>+{pais.cod}</span><span aria-hidden="true" className="text-xs opacity-60">▾</span>
                  <select aria-label="País del número de WhatsApp" value={paisId} onChange={(e) => setPaisId(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-black">
                    {PAISES.map((x) => <option key={x.id} value={x.id}>{x.bandera} {x.nombre} (+{x.cod})</option>)}
                  </select>
                </label>
                <input
                  className="campo-xl !rounded-l-none" type="tel" inputMode="numeric" autoComplete="tel-national" value={telefono}
                  onChange={(e) => setTelefono(e.target.value.replace(/[^\d\s-]/g, ''))}
                  placeholder={pais.id === 'VE' ? '412 1234567' : 'Tu número, sin el código del país'}
                />
              </div>
            )}
          </div>
          {error && <div className="bg-white text-red-700 font-bold rounded-2xl px-4 py-3 text-base">⚠️ {error}</div>}
          <button disabled={cargando || disponibles < 1} className="btn-amarillo w-full rounded-xl py-4 text-lg uppercase disabled:opacity-50">
            {cargando ? 'Entrando...' : 'Comprar cartones'}
          </button>
        </div>
      </div>
    </form>
  );
}

// Paso 1 del proceso: elegir los cartones (máximo = la cantidad de la tarjeta). El círculo amarillo ¿? elige al azar los que faltan.
// Lo que el jugador YA tiene en este sorteo: su compra pendiente de pago (sin comprobante y vigente) y sus cartas
// (por pagar / pagadas). Sirve para que sus cartas aparezcan como TUYAS (no como "ya no está disponible") y para avisarle
// que lo que aparte ahora se suma a su compra pendiente.
function useMiOrden(sorteoId, refresco) {
  const [d, setD] = useState({ pendiente: null, propias: [] });
  useEffect(() => {
    if (!sorteoId) return undefined;
    let vivo = true;
    Promise.all([
      apiFetch('/ventas/mis-pendientes').catch(() => ({ pendientes: [] })),
      apiFetch('/cartones/mias?sorteo_id=' + sorteoId + '&incluir_inactivos=1').catch(() => ({ cartones: [] })),
    ]).then(([p, m]) => {
      if (!vivo) return;
      const pendiente = (p.pendientes || []).find((v) => v.sorteoId === sorteoId && !v.enRevision && v.segRestantes != null && v.segRestantes > 0) || null;
      const porGrupo = new Map();
      (m.cartones || []).filter((c) => c.propio).forEach((c) => { const g = c.grupo ?? c.numero; if (!porGrupo.has(g) || c.estado === 'vendido') porGrupo.set(g, c.estado); });
      const propias = [...porGrupo.entries()].map(([grupo, estado]) => ({ grupo, estado })).sort((a, b) => a.grupo - b.grupo);
      setD({ pendiente, propias });
    });
    return () => { vivo = false; };
  }, [sorteoId, refresco]);
  return d;
}

function ElegirCartonesModal({ sorteo, gruposMap, seleccionados, toggleNumero, cantidad, elegirAzar, onContinuar, comprando, error, avisoLimite, onClose, orden }) {
  const [busqueda, setBusqueda] = useState('');
  const [verGrupo, setVerGrupo] = useState(null);
  const unidades = useMemo(() => [...gruposMap.entries()].sort((a, b) => a[0] - b[0]).map(([grupo, cards]) => ({
    grupo, cards, libre: cards.every((c) => c.estado === 'disponible'), elegido: cards.every((c) => seleccionados.has(c.numero)),
  })), [gruposMap, seleccionados]);
  const libres = useMemo(() => unidades.filter((u) => u.libre), [unidades]);
  const elegidos = libres.filter((u) => u.elegido).length;
  const maximo = Math.max(Math.min(cantidad, libres.length), 1);
  const completo = elegidos >= maximo;
  const q = busqueda.replace(/\D/g, '');
  const mostradas = q ? libres.filter((u) => String(u.grupo).includes(q)) : libres;
  const esCombo = sorteo.tipo_venta > 1;
  const pill = { background: '#2a1a8f', color: '#fff' };
  return (
    <ModalCompra
      onClose={onClose}
      pie={(
        <>
          {error && <div className="text-sm text-red-600 font-bold text-center mb-2">{error}</div>}
          <button
            type="button" disabled={!completo || comprando} onClick={onContinuar}
            className="w-full rounded-lg py-4 text-lg font-black uppercase"
            style={completo && !comprando ? { background: 'linear-gradient(135deg, #6d3df5 0%, #3b63f0 100%)', color: '#fff' } : { background: '#eeeeee', color: '#777' }}
          >{comprando ? 'Reservando…' : (orden && orden.pendiente ? 'Continuar (se suma a tu compra)' : 'Continuar')}</button>
        </>
      )}
    >
      {orden && orden.pendiente && (
        <div className="rounded-lg px-3 py-2 mb-3 text-sm" style={{ background: '#fffbeb', border: '1px solid #f59e0b', color: '#78350f' }}>
          ⚠️ <b>Ya tienes {orden.pendiente.cartas.length === 1 ? 'la carta' : 'las cartas'} {orden.pendiente.cartas.join(', ')} apartada(s) sin pagar</b> (Bs {Number(orden.pendiente.monto || 0).toFixed(2)}).
          Lo que elijas ahora se <b>suma a esa misma compra</b>: pagarás todo junto y el tiempo para pagar se reinicia.
        </div>
      )}
      {orden && orden.propias.length > 0 && (
        <div className="mb-3 text-sm" style={{ color: '#374151' }}>
          <div className="font-bold mb-1">Tus cartas en este sorteo:</div>
          <div className="flex flex-wrap gap-1.5">
            {orden.propias.map((p) => (
              <span key={p.grupo} className="rounded-full px-2.5 py-1 text-xs font-black" style={p.estado === 'vendido' ? { background: '#fef3c7', color: '#92400e', border: '1px solid #f59e0b' } : { background: '#dcfce7', color: '#166534', border: '1px solid #4ade80' }}>
                {p.grupo} · {p.estado === 'vendido' ? '⏳ tuya, por pagar' : '✅ tuya'}
              </span>
            ))}
          </div>
        </div>
      )}
      <h4 className="text-xl font-bold text-center mb-4">Selecciona tus {esCombo ? 'combos' : 'cartones'} (Máximo: {maximo})</h4>
      <input
        type="text" inputMode="numeric" value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
        placeholder={`Filtra tus ${esCombo ? 'combos' : 'cartones'} favoritos...`}
        className="w-full rounded-lg px-4 py-3 text-lg outline-none mb-3"
        style={{ border: '1px solid #d1d5db', boxShadow: '0 2px 4px rgba(0,0,0,.12)', color: '#222' }}
      />
      {avisoLimite && <div className="text-sm text-red-600 font-bold text-center mb-2">{avisoLimite}</div>}
      <div className="relative">
        <div className="grid grid-cols-4 gap-x-3 gap-y-2 overflow-y-auto pr-1" style={{ maxHeight: '48vh' }}>
          <div className="flex flex-col items-center gap-1">
            <button
              type="button" onClick={elegirAzar} disabled={completo} aria-label="Escoger al azar"
              className="w-full aspect-square rounded-full flex items-center justify-center font-black text-2xl active:scale-95 disabled:opacity-40"
              style={{ background: '#c9d3ff', color: '#1a1262', border: '2px solid #8aa2ff' }}
            >¿?</button>
            <span className="text-xs font-bold rounded px-2 py-0.5" style={{ ...pill, background: '#e5e7eb', color: '#2a1a8f' }}>AZAR</span>
          </div>
          {mostradas.map((u) => (
            <div key={u.grupo} className="flex flex-col items-center gap-1">
              <button
                type="button" onClick={() => toggleNumero(u.cards[0])} aria-pressed={u.elegido}
                className="w-full aspect-square rounded-full flex items-center justify-center font-bold text-2xl active:scale-95"
                style={u.elegido ? { background: '#6b7280', color: '#fff', border: '2px solid #6b7280' } : { background: '#fff', color: '#6b7280', border: '2px solid #9ca3af' }}
              >{u.grupo}</button>
              <button type="button" onClick={() => setVerGrupo(u.grupo)} aria-label={`Ver cartón ${u.grupo}`} className="text-xs font-bold rounded px-2 py-0.5" style={pill}>VER</button>
            </div>
          ))}
        </div>
        {!mostradas.length && (() => {
          const mia = q && orden ? orden.propias.find((p) => String(p.grupo) === q) : null;
          return mia
            ? <div className="text-center py-6 font-bold" style={{ color: '#92400e' }}>La carta {q} ya es tuya ({mia.estado === 'vendido' ? 'apartada, falta pagarla' : 'ya está pagada'}).</div>
            : <div className="text-center text-gray-500 py-6">No hay {esCombo ? 'combos' : 'cartones'} con ese número.</div>;
        })()}
        {completo && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none font-bold text-xl" style={{ background: 'rgba(255,255,255,.72)', color: '#222' }}>
            <span>Ya seleccionaste tus {esCombo ? 'combos' : 'cartones'}, continúa con tu compra</span>
            <span className="text-3xl leading-none mt-2">↓</span>
          </div>
        )}
      </div>
      {verGrupo != null && (
        <VerCartonModal
          sorteoId={sorteo.id}
          grupo={verGrupo}
          grupos={libres.map((u) => u.grupo)}
          elegido={!!unidades.find((u) => u.grupo === verGrupo)?.elegido}
          onToggle={(g) => { const u = unidades.find((x) => x.grupo === g); if (u) toggleNumero(u.cards[0]); }}
          onCambiar={setVerGrupo}
          onClose={() => setVerGrupo(null)}
        />
      )}
    </ModalCompra>
  );
}

// Compra del jugador que ya entró: tarjeta de inicio + pasos. El paso de pago lo abre UserJugar (pagoVenta -> PagoMovilModal).
function ProcesoCompra({ sorteo, gruposMap, seleccionados, setSeleccionados, toggleNumero, setCantidadAzar, elegirAzar, onConfirmar, comprando, error, avisoLimite, onCambiarSorteo }) {
  const { user } = useAuth();
  const [cantidad, setCantidad] = useState(1);
  const [abierto, setAbierto] = useState(false);
  const libres = useMemo(() => [...gruposMap.values()].filter((cards) => cards.every((c) => c.estado === 'disponible')).length, [gruposMap]);
  const cant = Math.min(Math.max(parseInt(cantidad, 10) || 1, 1), Math.max(libres, 1));
  const orden = useMiOrden(sorteo.id, `${abierto}|${comprando}|${libres}`);

  function abrir(c) {
    const n = Math.min(Math.max(parseInt(c, 10) || 1, 1), Math.max(libres, 1));
    setCantidadAzar(n); // el límite de elegir y el "al azar" de UserJugar usan este valor
    setSeleccionados(new Set());
    setAbierto(true);
  }
  // Si entró desde la tarjeta de inicio (sin sesión), la cantidad que eligió ahí abre directo la ventana de cartones.
  useEffect(() => {
    if (!libres) return;
    let pendiente = null;
    try { pendiente = localStorage.getItem('rs_compra_cantidad'); localStorage.removeItem('rs_compra_cantidad'); } catch (e) { /* sin almacenamiento */ }
    if (pendiente) { setCantidad(parseInt(pendiente, 10) || 1); abrir(pendiente); }
  }, [libres > 0]);

  async function continuar() {
    const ok = await onConfirmar();
    if (ok) setAbierto(false);
  }

  return (
    <div className="pb-10">
      <TarjetaCompra
        sorteo={sorteo} disponibles={libres} agotado={gruposMap.size > 0 && libres === 0} cantidad={cantidad} setCantidad={setCantidad}
        nombre={(user && user.nombre) || ''} telefono={(user && user.whatsapp) || ''} soloLectura
        onSubmit={(e) => { e.preventDefault(); if (libres > 0) abrir(cant); }}
      />
      {onCambiarSorteo && <div className="text-center mt-3"><button type="button" onClick={onCambiarSorteo} className="text-sm underline text-slate-300 hover:text-white">Cambiar de sorteo</button></div>}
      {abierto && (
        <ElegirCartonesModal
          sorteo={sorteo} gruposMap={gruposMap} seleccionados={seleccionados} toggleNumero={toggleNumero} cantidad={cant}
          elegirAzar={elegirAzar} onContinuar={continuar} comprando={comprando} error={error} avisoLimite={avisoLimite} orden={orden}
          onClose={() => { setAbierto(false); setSeleccionados(new Set()); }}
        />
      )}
    </div>
  );
}

// Aviso fijo del jugador con sus compras apartadas: cuánto le queda para enviar el comprobante, o
// "en revisión" si ya lo envió. También sirve para retomar el pago si cerró el modal o recargó la página.
function PendientesPago({ refresco, onAbrir, onCambio }) {
  const [lista, setLista] = useState([]);
  const [, setTick] = useState(0);
  const cargadoEn = useRef(Date.now());
  const abrioSolo = useRef(false);

  function cargar() {
    apiFetch('/ventas/mis-pendientes').then((d) => {
      cargadoEn.current = Date.now();
      const l = d.pendientes || [];
      setLista(l);
      // Al cargar la página (p. ej. el celular la recargó al volver de la app del banco) se vuelve a abrir SOLA la ventana de pago
      // de la compra que sigue pendiente, para que el jugador no crea que la perdió y vuelva a apartar cartas.
      if (!abrioSolo.current) {
        abrioSolo.current = true;
        const p = l.find((v) => !v.enRevision && v.segRestantes != null && v.segRestantes > 0);
        if (p && onAbrir) onAbrir({ id: p.id, monto: p.monto, cartas: p.cartas, segRestantes: p.segRestantes });
      }
    }).catch(() => {});
  }
  async function cancelar(v) {
    if (!confirm(`¿Cancelar la compra de la(s) carta(s) ${v.cartas.join(', ')}? Se liberan para otras personas.`)) return;
    try {
      await apiFetch(`/ventas/${v.id}/cancelar`, { method: 'POST' });
      cargar();
      if (onCambio) onCambio();
    } catch (e) { alert(e.message); cargar(); }
  }

  useEffect(() => { cargar(); }, [refresco]);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    const poll = setInterval(cargar, 20000);
    const on = () => cargar();
    socket.on('compra-resuelta', on);
    return () => { clearInterval(t); clearInterval(poll); socket.off('compra-resuelta', on); };
  }, []);

  const transcurrido = Math.floor((Date.now() - cargadoEn.current) / 1000);
  const visibles = lista.filter((v) => v.enRevision || (v.segRestantes != null && v.segRestantes - transcurrido > 0));
  if (!visibles.length) return null;
  return (
    <div className="space-y-2">
      {visibles.map((v) => {
        const resta = v.enRevision ? null : Math.max(0, v.segRestantes - transcurrido);
        return (
          <div key={v.id} className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-3 flex-wrap ${v.enRevision ? 'bg-sky-500/10 border-sky-500/40' : 'bg-amber-500/10 border-amber-500/50'}`}>
            <div className="text-sm">
              {v.enRevision
                ? <>🕒 Carta(s) <b>{v.cartas.join(', ')}</b> — comprobante enviado, <b>esperando que el administrador verifique el pago</b>.</>
                : <>⏳ Carta(s) <b>{v.cartas.join(', ')}</b> apartadas (total <b>Bs {Number(v.monto || 0).toFixed(2)}</b>) — te quedan <b className={resta <= 60 ? 'text-red-300' : 'text-amber-200'}>{formatoMMSS(resta)}</b> para pagar y enviar el comprobante.
                  <div className="text-xs mt-1 opacity-90">Si apartas más cartas se <b>suman a esta compra</b>: pagas todo junto.</div></>}
            </div>
            {!v.enRevision && (
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => cancelar(v)} className="text-xs text-red-300 underline font-bold">Cancelar</button>
                <button type="button" onClick={() => onAbrir({ id: v.id, monto: v.monto, cartas: v.cartas, segRestantes: resta })} className="btn-amarillo rounded-xl px-4 py-2 text-sm uppercase">Pagar ahora</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Aviso al jugador del resultado de su pago: verificado, comprobante rechazado (con el motivo) o
// tiempo agotado. Llega en vivo y, si no estaba conectado, se muestra la próxima vez que entre.
function AvisosCompra({ onCambio }) {
  const [avisos, setAvisos] = useState([]);
  function cargar() { apiFetch('/ventas/mis-avisos').then((d) => setAvisos(d.avisos || [])).catch(() => {}); }
  useEffect(() => {
    cargar();
    const on = () => { cargar(); if (onCambio) onCambio(); };
    socket.on('compra-resuelta', on);
    return () => socket.off('compra-resuelta', on);
  }, []);
  async function cerrar(a) {
    setAvisos((prev) => prev.filter((x) => x.id !== a.id));
    try { await apiFetch(`/ventas/${a.id}/aviso-visto`, { method: 'POST' }); } catch (e) {}
  }
  const a = avisos[0];
  if (!a) return null;
  const cartas = a.cartas.join(', ');
  const cfg = a.resolucion === 'verificada'
    ? { titulo: '✅ ¡Pago verificado!', clase: 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200', texto: <>El administrador verificó tu pago. Las carta(s) <b>{cartas}</b> ya son tuyas, ¡a jugar!</> }
    : a.resolucion === 'rechazada'
    ? { titulo: '❌ Comprobante rechazado', clase: 'bg-red-500/10 border-red-500/40 text-red-200', texto: <>El administrador no aceptó tu comprobante y las carta(s) <b>{cartas}</b> se liberaron.{a.motivo && <> Motivo: <b>{a.motivo}</b>.</>} Si ya pagaste, escríbele por el grupo de WhatsApp.</> }
    : { titulo: '⏰ Se acabó el tiempo', clase: 'bg-amber-500/10 border-amber-500/40 text-amber-200', texto: <>No enviaste el comprobante a tiempo y las carta(s) <b>{cartas}</b> se liberaron. Si todavía las quieres, vuelve a apartarlas.</> };
  return (
    <Modal title={cfg.titulo} onClose={() => cerrar(a)} centerTitle>
      <div className="space-y-3 text-center">
        <div className={`border rounded-lg px-3 py-3 text-sm ${cfg.clase}`}>{cfg.texto}</div>
        {a.resolucion === 'rechazada' && <WhatsAppButton className="w-full" />}
        <button type="button" className="btn-amarillo w-full rounded-2xl py-3 text-lg uppercase" onClick={() => cerrar(a)}>Entendido</button>
      </div>
    </Modal>
  );
}

// Vista grande de un cartón de la tienda (con ◀ ▶ para recorrer los libres) para elegir con calma.
function VerCartonModal({ sorteoId, grupo, grupos, elegido, onToggle, onCambiar, onClose }) {
  const [cartones, setCartones] = useState(null);
  const [error, setError] = useState('');
  const idx = grupos.indexOf(grupo);
  useEffect(() => {
    setCartones(null);
    setError('');
    apiFetch(`/cartones/vista/${sorteoId}?grupos=${grupo}`)
      .then((d) => { const u = (d.unidades || []).find((x) => x.grupo === grupo); if (u) setCartones(u.cartones); else setError('No se pudo cargar este cartón.'); })
      .catch((e) => setError(e.message));
  }, [sorteoId, grupo]);

  return (
    <Modal title={`🔍 ${cartones && cartones.length > 1 ? 'Combo' : 'Cartón'} ${grupo}`} onClose={onClose} centerTitle>
      <div className="space-y-3">
        {error && <div className="text-sm text-red-300 text-center">{error}</div>}
        {!cartones && !error && <Spinner />}
        {cartones && (cartones.length > 1
          ? <ComboCard grupo={grupo} color={cartones[0].color} cartones={cartones.map((c) => ({ ...c, marcados: [] }))} compact={false} legible />
          : <MiniCard carton={{ ...cartones[0], marcados: [] }} compact={false} legible />)}
        <div className="flex items-center gap-2">
          <button type="button" disabled={idx <= 0} onClick={() => onCambiar(grupos[idx - 1])} className="px-4 py-3 rounded-xl bg-slate-700 text-white font-black disabled:opacity-30">◀</button>
          <button
            type="button"
            onClick={() => onToggle(grupo)}
            className={`flex-1 py-3 rounded-xl font-black text-base ${elegido ? 'bg-red-600/80 text-white' : 'btn-amarillo uppercase'}`}
          >
            {elegido ? 'Quitar de mi selección' : '✓ Elegir este cartón'}
          </button>
          <button type="button" disabled={idx < 0 || idx >= grupos.length - 1} onClick={() => onCambiar(grupos[idx + 1])} className="px-4 py-3 rounded-xl bg-slate-700 text-white font-black disabled:opacity-30">▶</button>
        </div>
        <p className="text-[11px] text-center text-slate-400">◀ ▶ recorren los cartones libres para comparar.</p>
      </div>
    </Modal>
  );
}

// Admin: compras con comprobante adjunto esperando su verificación. Aparece arriba de todo mientras haya alguna.
function ComprasPorVerificar() {
  const [ventas, setVentas] = useState([]);
  const [ampliada, setAmpliada] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [msg, setMsg] = useState('');
  const vistasRef = useRef(null);

  function cargar() {
    apiFetch('/ventas/por-verificar').then((d) => {
      const lista = d.ventas || [];
      if (vistasRef.current && lista.some((v) => !vistasRef.current.has(v.id))) reproducirBeep();
      vistasRef.current = new Set(lista.map((v) => v.id));
      setVentas(lista);
    }).catch(() => {});
  }
  useEffect(() => {
    cargar();
    const on = () => cargar();
    socket.on('compra-por-verificar', on);
    socket.on('compra-resuelta', on);
    socket.on('sorteos-cambio', on);
    const t = setInterval(cargar, 20000);
    return () => { clearInterval(t); socket.off('compra-por-verificar', on); socket.off('compra-resuelta', on); socket.off('sorteos-cambio', on); };
  }, []);

  async function verificar(v) {
    if (!confirm(`¿Confirmar el pago de ${v.jugador}?\n\n${v.cantidad} ${v.cantidad === 1 ? 'carta' : 'cartas'}: ${v.cartas.join(', ')}\nTotal: ${money(v.monto)}${v.cantidad > 1 ? `\n\nRevisa que el comprobante cubra las ${v.cantidad} cartas (${money(v.monto)}).` : ''}`)) return;
    setOcupado(v.id);
    try {
      const d = await apiFetch(`/ventas/${v.id}/verificar`, { method: 'PUT' });
      setMsg(`✅ Pago verificado: ${v.jugador} — carta(s) ${v.cartas.join(', ')}${d.regalos && d.regalos.length ? ` · 🎁 regalo: ${d.regalos.join(', ')}` : ''}`);
    } catch (e) { setMsg(`❌ ${e.message}`); }
    setOcupado(null);
    cargar();
  }
  async function rechazar(v) {
    const motivo = prompt(`¿Por qué rechazas el comprobante de ${v.jugador}? (opcional, ej: "el monto no coincide"). Las cartas se liberan.`, '');
    if (motivo === null) return;
    setOcupado(v.id);
    try {
      await apiFetch(`/ventas/${v.id}/rechazar`, { method: 'PUT', body: JSON.stringify({ motivo }) });
      setMsg(`🚫 Comprobante rechazado: ${v.jugador} — carta(s) ${v.cartas.join(', ')} liberadas.`);
    } catch (e) { setMsg(`❌ ${e.message}`); }
    setOcupado(null);
    cargar();
  }

  if (!ventas.length && !msg) return null;
  const esPdf = (u) => /\.pdf$/i.test(u || '');
  return (
    <Card className="mb-4 border-amber-500/50 bg-amber-500/5 space-y-3">
      <h3 className="font-bold text-amber-200 flex items-center gap-2">💳 Compras por verificar {ventas.length > 0 && <Badge tone="yellow">{ventas.length}</Badge>}</h3>
      <p className="text-[11px] text-slate-400 -mt-2">Los comprobantes se borran solos 24 horas después de aprobarlos o rechazarlos.</p>
      {msg && <div className="text-sm text-violet-200 bg-violet-500/10 border border-bingopurple/30 rounded-lg px-3 py-2 flex justify-between gap-2"><span>{msg}</span><button type="button" onClick={() => setMsg('')} className="text-slate-400">✕</button></div>}
      {ventas.map((v) => (
        <div key={v.id} className="bg-slate-800/50 rounded-xl p-3 flex flex-wrap items-center gap-3">
          {esPdf(v.comprobante)
            ? <a href={v.comprobante} target="_blank" rel="noopener noreferrer" className="w-20 h-20 rounded-lg bg-slate-700 flex items-center justify-center text-3xl shrink-0">📄</a>
            : <button type="button" onClick={() => setAmpliada(v.comprobante)} className="shrink-0"><img src={v.comprobante} alt="Comprobante" className="w-20 h-20 object-cover rounded-lg border border-slate-600" /></button>}
          <div className="flex-1 min-w-[180px] text-sm">
            <div className="font-bold text-slate-100">{v.jugador} {v.whatsapp && <span className="text-xs font-normal text-slate-400">· {v.whatsapp}</span>}</div>
            <div className="text-slate-300">Sorteo #{v.sorteoId} · carta(s) <b className="text-violet-300">{v.cartas.join(', ')}</b> · <b className="text-emerald-400">{money(v.monto)}</b></div>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <span className={`rounded-lg px-3 py-1 text-2xl font-black ${v.cantidad > 1 ? 'bg-amber-500/25 border-2 border-amber-400 text-amber-200' : 'bg-slate-700/60 border border-slate-600 text-slate-100'}`}>
                {v.cantidad} {v.cantidad === 1 ? 'CARTA' : 'CARTAS'}
              </span>
              {v.sumada && <span className="rounded-lg px-3 py-1 text-xl font-black bg-fuchsia-500/25 border-2 border-fuchsia-400 text-fuchsia-200">➕ SUMADA</span>}
            </div>
            <div className="text-sm mt-0.5">{v.referencia && <>🔢 Referencia: <b className="text-amber-300 tracking-widest">****{v.referencia}</b></>}
              {v.referenciaRepetida && <span className="ml-2 text-xs font-bold text-red-300 bg-red-500/15 border border-red-500/40 rounded px-1.5 py-0.5">⚠️ ya usada en otra compra</span>}
            </div>
            {v.imagenRepetida && (
              <div className={`mt-1 text-xs font-bold text-red-200 rounded-lg px-2 py-1 ${v.imagenRepetida.rechazada ? 'bg-red-600/40 border-2 border-red-400' : 'bg-red-500/20 border border-red-500/60'}`}>
                {v.imagenRepetida.rechazada
                  ? <>⛔ Esta MISMA imagen ya fue RECHAZADA antes en la compra #{v.imagenRepetida.ventaId} de {v.imagenRepetida.jugador} (Sorteo #{v.imagenRepetida.sorteoId}). Probable comprobante falso o reutilizado.</>
                  : <>🚨 Esta MISMA imagen ya se usó en la compra #{v.imagenRepetida.ventaId} de {v.imagenRepetida.jugador} (Sorteo #{v.imagenRepetida.sorteoId}{v.imagenRepetida.verificada ? ', ya verificada' : ''}). Puede ser un comprobante reutilizado: revísalo con tu banco.</>}
              </div>
            )}
            {v.analisisIa ? (
              <div className={`mt-1.5 rounded-lg px-2.5 py-2 text-xs space-y-1 border ${
                v.analisisIa.semaforo === 'rechazar'
                  ? 'bg-red-600/25 border-red-400 text-red-100'
                  : v.analisisIa.semaforo === 'revisar'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                    : 'bg-emerald-500/15 border-emerald-400/60 text-emerald-100'
              }`}>
                <div className="font-black flex items-center gap-1.5 flex-wrap">
                  <span>
                    {v.analisisIa.semaforo === 'rechazar' ? '🚨 IA: ALERTA' : v.analisisIa.semaforo === 'revisar' ? '⚠️ IA: Revisar' : '✅ IA: Comprobante válido'}
                  </span>
                  {v.analisisIa.monto != null && <span>· Bs {Number(v.analisisIa.monto).toFixed(2)}</span>}
                  {v.analisisIa.referencia && <span>· Ref {v.analisisIa.referencia}</span>}
                  {v.analisisIa.banco && <span>· {v.analisisIa.banco}</span>}
                  {(v.analisisIa.fechaPago || v.analisisIa.horaPago) && <span>· {v.analisisIa.fechaPago} {v.analisisIa.horaPago}</span>}
                </div>
                {Array.isArray(v.analisisIa.alertas) && v.analisisIa.alertas.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 font-bold">
                    {v.analisisIa.alertas.map((a, idxA) => <li key={idxA}>{a}</li>)}
                  </ul>
                )}
              </div>
            ) : (
              <div className="mt-1 text-[11px] text-slate-400 italic">🤖 Analizando comprobante con IA…</div>
            )}
            <div className="text-xs text-slate-500">Enviado: {v.enviadoEn}</div>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button variant="success" disabled={ocupado === v.id} onClick={() => verificar(v)}>✅ Verificar pago</Button>
            <Button variant="danger" disabled={ocupado === v.id} onClick={() => rechazar(v)}>❌ Rechazar</Button>
          </div>
        </div>
      ))}
      {ampliada && (
        <Modal title="Comprobante de pago" onClose={() => setAmpliada(null)} wide>
          <img src={ampliada} alt="Comprobante" className="w-full max-h-[75vh] object-contain rounded-lg bg-black" />
        </Modal>
      )}
    </Card>
  );
}

// Configuración: datos de pago móvil que ve el jugador al apartar + minutos para pagar.
function PagoMovilConfig() {
  const [f, setF] = useState({ banco: '', telefono: '', cedula: '', titular: '', notas: '', minutos: 5 });
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { apiFetch('/settings/pago-movil').then((d) => setF({ banco: d.banco || '', telefono: d.telefono || '', cedula: d.cedula || '', titular: d.titular || '', notas: d.notas || '', minutos: d.minutos || 5 })).catch(() => {}); }, []);
  async function guardar() {
    setGuardando(true);
    setMsg('');
    try {
      await apiFetch('/settings/pago-movil', { method: 'PUT', body: JSON.stringify({ ...f, minutos: Number(f.minutos) }) });
      setMsg('✅ Datos guardados');
    } catch (e) { setMsg(`❌ ${e.message}`); }
    setGuardando(false);
  }
  return (
    <Card className="space-y-3 max-w-xl">
      <div>
        <Label>💳 Datos de Pago Móvil</Label>
        <p className="text-xs text-slate-500 mt-1">Es lo que ve el jugador apenas aparta sus cartones. Tiene que pagar y adjuntar el comprobante dentro del tiempo indicado, o las cartas se liberan solas.</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div><Label>Banco</Label><Input value={f.banco} onChange={(e) => setF({ ...f, banco: e.target.value })} placeholder="Ej: Banesco (0134)" /></div>
        <div><Label>Teléfono</Label><Input value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} placeholder="Ej: 0414-1234567" /></div>
        <div><Label>Cédula / RIF</Label><Input value={f.cedula} onChange={(e) => setF({ ...f, cedula: e.target.value })} placeholder="Ej: V-12345678" /></div>
        <div><Label>Titular</Label><Input value={f.titular} onChange={(e) => setF({ ...f, titular: e.target.value })} placeholder="Nombre del titular" /></div>
      </div>
      <div><Label>Notas para el jugador (opcional)</Label><Input value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} placeholder="Ej: Escribe tu nombre en el concepto" /></div>
      <div className="max-w-[180px]"><Label>Minutos para pagar</Label><Input type="number" min="1" max="120" value={f.minutos} onChange={(e) => setF({ ...f, minutos: e.target.value })} /></div>
      {msg && <div className="text-sm text-violet-300">{msg}</div>}
      <Button disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</Button>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// HISTORIAL (admin): sorteos jugados con sus participantes + cuántos cartones jugó cada persona por mes
// ---------------------------------------------------------------------------
const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function nombreDeMes(mes) {
  if (!mes) return 'Todos los meses';
  const [a, m] = String(mes).split('-');
  return `${MESES_ES[(parseInt(m, 10) || 1) - 1] || mes} ${a}`;
}
function descargarCSV(nombre, filas) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + filas.map((f) => f.map(esc).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AdminHistorial() {
  const [vista, setVista] = useState('jugadores'); // 'jugadores' | 'sorteos'
  const [meses, setMeses] = useState([]);
  const [mes, setMes] = useState(() => new Date().toISOString().slice(0, 7));
  const [q, setQ] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [sorteos, setSorteos] = useState(null);
  const [jugadores, setJugadores] = useState(null);
  const [abierto, setAbierto] = useState(null); // sorteo_id o jugador_id desplegado
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/historial/meses').then((d) => {
      setMeses(d.meses || []);
      // Si el mes actual no tiene sorteos jugados, se arranca en el más reciente que sí tenga.
      setMes((actual) => ((d.meses || []).some((m) => m.mes === actual) || !(d.meses || []).length ? actual : d.meses[0].mes));
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setAbierto(null); setDetalle(null); setError('');
    if (vista === 'sorteos') {
      setSorteos(null);
      apiFetch(`/historial/sorteos?mes=${mes}`).then((d) => setSorteos(d.sorteos)).catch((e) => setError(e.message));
    } else {
      setJugadores(null);
      const t = setTimeout(() => {
        apiFetch(`/historial/jugadores?mes=${mes}&q=${encodeURIComponent(q.trim())}&min=${min || 0}&max=${max === '' ? '' : max}`)
          .then((d) => setJugadores(d.jugadores)).catch((e) => setError(e.message));
      }, q ? 300 : 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [vista, mes, q, min, max]);

  async function abrir(tipo, id) {
    if (abierto === id) { setAbierto(null); setDetalle(null); return; }
    setAbierto(id); setDetalle(null);
    try {
      const d = await apiFetch(tipo === 'sorteo' ? `/historial/sorteos/${id}` : `/historial/jugadores/${id}?mes=${mes}`);
      setDetalle(d);
    } catch (e) { setError(e.message); }
  }

  const totalCartones = (jugadores || []).reduce((s, j) => s + (j.cartones || 0), 0);
  const optsMes = [{ mes: '', sorteos: meses.reduce((s, m) => s + m.sorteos, 0) }, ...meses];

  function exportar() {
    if (vista === 'jugadores' && jugadores) {
      descargarCSV(`jugadores-${mes || 'todos'}.csv`, [
        ['Jugador', 'WhatsApp', 'Sorteos', 'Cartones', 'De regalo', 'Pagó (Bs)', 'Ganó (Bs)'],
        ...jugadores.map((j) => [j.nombre, j.whatsapp, j.sorteos, j.cartones, j.regalo, j.monto, j.premios]),
      ]);
    } else if (vista === 'sorteos' && sorteos) {
      descargarCSV(`sorteos-${mes || 'todos'}.csv`, [
        ['Sorteo', 'Fecha', 'Color', 'Participantes', 'Cartones', 'Recaudado (Bs)', 'Ganadores'],
        ...sorteos.map((s) => [s.nombre || `#${s.sorteo_id}`, String(s.fecha_hora || '').replace('T', ' '), s.color, s.participantes, s.cartones, s.recaudado,
          (s.figuras || []).map((f) => `${f.label}: ${(f.ganadores || []).join(' / ') || '—'}`).join(' | ')]),
      ]);
    }
  }

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold text-violet-100">📚 Historial</h2>
      <p className="text-xs text-slate-400 -mt-2">Cada sorteo que se finaliza (o que se borra después de jugarse) queda guardado aquí con sus participantes, aunque ya no exista en la lista de Sorteos.</p>

      <div className="flex gap-2">
        {[['jugadores', '👥 Jugadores por mes'], ['sorteos', '🎯 Sorteos jugados']].map(([k, t]) => (
          <button key={k} type="button" onClick={() => setVista(k)}
            className={`flex-1 text-sm rounded-xl py-2 border transition ${vista === k ? 'bg-bingopurple/30 border-bingoaccent text-white' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}>{t}</button>
        ))}
      </div>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[170px]">
            <Label>Mes</Label>
            <Select value={mes} onChange={(e) => setMes(e.target.value)}>
              {optsMes.map((m) => <option key={m.mes || 'todos'} value={m.mes}>{nombreDeMes(m.mes)}{m.sorteos != null ? ` (${m.sorteos} sorteo${m.sorteos === 1 ? '' : 's'})` : ''}</option>)}
              {!optsMes.some((m) => m.mes === mes) && <option value={mes}>{nombreDeMes(mes)} (sin sorteos)</option>}
            </Select>
          </div>
          {vista === 'jugadores' && (
            <>
              <div className="flex-1 min-w-[160px]"><Label>Buscar persona</Label><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o WhatsApp" /></div>
              <div className="w-24"><Label>Mín. cartones</Label><Input type="number" min="0" value={min} onChange={(e) => setMin(e.target.value)} placeholder="0" /></div>
              <div className="w-24"><Label>Máx. cartones</Label><Input type="number" min="0" value={max} onChange={(e) => setMax(e.target.value)} placeholder="∞" /></div>
            </>
          )}
          <Button variant="ghost" onClick={exportar} disabled={vista === 'jugadores' ? !jugadores?.length : !sorteos?.length}>⬇ Descargar CSV</Button>
        </div>
        {vista === 'jugadores' && jugadores && (
          <div className="text-sm text-slate-300">
            <b className="text-violet-200">{jugadores.length}</b> persona{jugadores.length === 1 ? '' : 's'} · <b className="text-violet-200">{totalCartones}</b> cartones jugados en {nombreDeMes(mes).toLowerCase()}
          </div>
        )}
      </Card>

      {error && <div className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</div>}

      {vista === 'jugadores' && (
        <Card className="overflow-x-auto">
          {!jugadores ? <Spinner /> : !jugadores.length ? (
            <p className="text-center text-slate-500 py-6">No hay jugadores que coincidan con ese filtro.</p>
          ) : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-400 border-b border-slate-800">
                <th className="py-2 pr-3">Jugador</th><th className="py-2 pr-3">Sorteos</th>
                <th className="py-2 pr-3">Cartones</th><th className="py-2 pr-3">🎁</th><th className="py-2 pr-3">Pagó</th><th className="py-2 pr-3">Ganó</th>
              </tr></thead>
              <tbody>
                {jugadores.map((j) => (
                  <React.Fragment key={j.jugador_id}>
                    <tr onClick={() => abrir('jugador', j.jugador_id)} className="border-b border-slate-800/60 hover:bg-slate-800/30 cursor-pointer">
                      <td className="py-2 pr-3"><div className="font-semibold text-slate-100">{abierto === j.jugador_id ? '▾' : '▸'} {j.nombre}</div><div className="text-xs text-slate-500">{j.whatsapp}</div></td>
                      <td className="py-2 pr-3">{j.sorteos}</td>
                      <td className="py-2 pr-3 font-black text-violet-200">{j.cartones}</td>
                      <td className="py-2 pr-3">{j.regalo || ''}</td>
                      <td className="py-2 pr-3 text-emerald-400">{money(j.monto)}</td>
                      <td className="py-2 pr-3 text-amber-300">{j.premios ? money(j.premios) : ''}</td>
                    </tr>
                    {abierto === j.jugador_id && (
                      <tr><td colSpan="7" className="bg-slate-900/60 px-3 py-3">
                        {!detalle ? <Spinner /> : (
                          <div className="space-y-3">
                            <div>
                              <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Sorteos que jugó {mes ? `en ${nombreDeMes(mes)}` : ''}</div>
                              {(detalle.sorteos || []).map((s) => (
                                <div key={s.sorteo_id} className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-800/50 py-1">
                                  <span><b className="text-slate-200">{s.sorteo_nombre || `Sorteo #${s.sorteo_id}`}</b> · {String(s.fecha_hora || '').replace('T', ' ')} · {s.color}</span>
                                  <span><b>{s.cartones} cartones</b>{s.regalo ? ` · 🎁 ${s.regalo}` : ''}{(s.ganadas || []).length ? ` · 🏆 ${s.ganadas.map((g) => g.label).join(', ')}` : ''}</span>
                                </div>
                              ))}
                            </div>
                            <div>
                              <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Cartones por mes (todos los meses)</div>
                              <div className="flex flex-wrap gap-2">
                                {(detalle.porMes || []).map((m) => (
                                  <span key={m.mes} className="text-xs rounded-lg bg-slate-800 border border-slate-700 px-2 py-1">{nombreDeMes(m.mes)}: <b className="text-violet-200">{m.cartones}</b> cartones · {m.sorteos} sorteo{m.sorteos === 1 ? '' : 's'}</span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {vista === 'sorteos' && (
        <div className="space-y-3">
          {!sorteos ? <Spinner /> : !sorteos.length ? (
            <Card><p className="text-center text-slate-500 py-6">Todavía no hay sorteos jugados en {nombreDeMes(mes).toLowerCase()}.</p></Card>
          ) : sorteos.map((s) => (
            <Card key={s.sorteo_id} className="space-y-2">
              <button type="button" onClick={() => abrir('sorteo', s.sorteo_id)} className="w-full text-left">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-100">{abierto === s.sorteo_id ? '▾' : '▸'} {s.nombre || `Sorteo #${s.sorteo_id}`} <span className="text-xs font-normal text-slate-400">· {String(s.fecha_hora || '').replace('T', ' ')} · {s.color}</span></div>
                  <div className="flex gap-2 flex-wrap"><Badge>{s.participantes} participantes</Badge><Badge tone="green">{s.cartones} cartones</Badge><Badge tone="yellow">{money(s.recaudado)}</Badge></div>
                </div>
                <div className="text-xs text-slate-400 mt-1">{(s.figuras || []).map((f) => `${f.label}: ${(f.ganadores || []).join(' / ') || 'sin ganador'}`).join(' · ')}</div>
              </button>
              {abierto === s.sorteo_id && (
                <div className="overflow-x-auto">
                  {!detalle ? <Spinner /> : (
                    <table className="w-full text-sm">
                      <thead><tr className="text-left text-slate-400 border-b border-slate-800">
                        <th className="py-1.5 pr-3">Participante</th><th className="py-1.5 pr-3">Cartones</th><th className="py-1.5 pr-3">🎁</th><th className="py-1.5 pr-3">Pagó</th><th className="py-1.5 pr-3">Ganó</th>
                      </tr></thead>
                      <tbody>
                        {(detalle.participantes || []).map((p) => (
                          <tr key={p.id} className="border-b border-slate-800/60">
                            <td className="py-1.5 pr-3"><div className="font-semibold text-slate-100">{p.nombre}</div><div className="text-xs text-slate-500">{p.whatsapp}</div></td>
                            <td className="py-1.5 pr-3 font-bold text-violet-200">{p.cartones}</td><td className="py-1.5 pr-3">{p.regalo || ''}</td>
                            <td className="py-1.5 pr-3 text-emerald-400">{money(p.monto)}</td>
                            <td className="py-1.5 pr-3 text-amber-300">{(p.ganadas || []).length ? `🏆 ${p.ganadas.map((g) => g.label).join(', ')} (${money(p.premios)})` : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminApp() {
  const [tab, setTab] = useState('sorteos');
  function irASorteo(sorteoId) {
    window.__abrirSorteoPendiente = sorteoId;
    setTab('sorteos');
    window.dispatchEvent(new CustomEvent('abrir-panel-sorteo', { detail: sorteoId }));
  }
  const tabs = [
    { key: 'sorteos', label: 'Sorteos', icon: '🎯' },
    { key: 'ventas', label: 'Ventas', icon: '💹' },
    { key: 'jugadores', label: 'Jugadores', icon: '👥' },
    { key: 'historial', label: 'Historial', icon: '📚' },
    { key: 'actividad', label: 'Registro de Actividad', icon: '📋' },
    { key: 'config', label: 'Configuración', icon: '⚙️' },
  ];
  return (
    <Shell title="Panel de Administración" tabs={tabs} active={tab} onTab={setTab} right={<TopUserMenu />}>
      <ComprasPorVerificar />
      {tab === 'sorteos' && <AdminSorteos />}
      {tab === 'ventas' && <AdminVentas />}
      {tab === 'jugadores' && <AdminJugadores />}
      {tab === 'historial' && <AdminHistorial />}
      {tab === 'actividad' && <AdminActividad />}
      {tab === 'config' && <AdminConfiguracion />}
    </Shell>
  );
}

// ===========================================================================
// RAÍZ DE LA APLICACIÓN
// ===========================================================================
// Consulta de cartones abierta con el enlace directo (?ver=consulta) por alguien que YA tiene sesión iniciada
// (por ejemplo el admin): antes el enlace lo mandaba a su panel y nunca veía la consulta.
function ConsultaDirecta({ onSalir }) {
  const { user } = useAuth();
  return (
    <div className="min-h-screen px-4 py-6 flex items-start justify-center">
      <div className="w-full max-w-2xl rounded-3xl bg-slate-900/85 border-2 border-bingopurple/50 p-4 sm:p-6">
        <h2 className="flex items-center justify-center gap-2 whitespace-nowrap font-black text-white mb-4 leading-tight" style={{ fontSize: 'clamp(1.05rem, 5.4vw, 1.5rem)' }}><span aria-hidden="true">🔎</span><span>Consulta tus cartones</span></h2>
        <ConsultaCartonesPanel onVolver={onSalir} mostrarSala={user.role !== 'admin'} />
      </div>
    </div>
  );
}

function Root() {
  const { user, loading } = useAuth();
  const quiereConsulta = useRef(new URLSearchParams(window.location.search).get('ver') === 'consulta');
  const consultaAlCargar = useRef(null); // se decide una sola vez: ¿ya había sesión cuando se abrió el enlace?
  const [consultaCerrada, setConsultaCerrada] = useState(false);
  if (loading) return <div className="min-h-screen flex items-center justify-center"><Spinner /></div>;
  if (consultaAlCargar.current === null) consultaAlCargar.current = quiereConsulta.current && !!user;
  if (user && consultaAlCargar.current && !consultaCerrada) {
    return <ConsultaDirecta onSalir={() => { try { window.history.replaceState(null, '', window.location.pathname); } catch (e) { /* sin historial: no pasa nada */ } setConsultaCerrada(true); }} />;
  }
  if (!user) return <AuthScreen />;
  return user.role === 'admin' ? <AdminApp /> : <UserApp />;
}

// Tarjeta personalizada de Feliz Año Nuevo 2027: se muestra UNA ÚNICA VEZ al jugador
// la primera vez que abre el sistema (durante enero 2027) usando el logo y nombre de este bingo.
const FELIZ_ANIO_2027_KEY = 'bingo_feliz_anio_2027_visto';
const FELIZ_ANIO_2027_HASTA = Date.UTC(2027, 0, 16, 4, 0, 0); // Fin del 15 de enero de 2027 (hora Venezuela, UTC-4)

function TarjetaFelizAnio2027() {
  const { user, loading } = useAuth();
  const settings = useSettings();
  const [abierto, setAbierto] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const evaluadoRef = useRef(false);

  useEffect(() => {
    if (loading || evaluadoRef.current) return;
    evaluadoRef.current = true;
    if (Date.now() >= FELIZ_ANIO_2027_HASTA) return;
    if (user && user.role === 'admin') return;
    try {
      if (new URLSearchParams(window.location.search).get('ver') === 'chat') return;
      if (localStorage.getItem(FELIZ_ANIO_2027_KEY) === '1') return;
      localStorage.setItem(FELIZ_ANIO_2027_KEY, '1');
      setAbierto(true);
    } catch (e) { /* sin localStorage: no insistir */ }
  }, [loading, user]);

  useEffect(() => {
    if (!abierto) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setAbierto(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [abierto]);

  const logoSrc = (settings && settings.logoUrl) || '/logo.png';
  useEffect(() => { setLogoError(false); }, [logoSrc]);

  if (!abierto) return null;

  const nombreBingo = ((typeof document !== 'undefined' && document.title) || 'Nuestro Bingo').split('—')[0].split('|')[0].trim() || 'Nuestro Bingo';
  const estrellas = [
    { top: '7%', left: '10%', tam: 16, delay: '0s' },
    { top: '13%', right: '11%', tam: 20, delay: '.5s' },
    { top: '34%', left: '6%', tam: 12, delay: '1.1s' },
    { top: '38%', right: '7%', tam: 14, delay: '.8s' },
    { bottom: '20%', left: '9%', tam: 15, delay: '.3s' },
    { bottom: '18%', right: '10%', tam: 13, delay: '1.4s' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Feliz Año Nuevo 2027 de parte de ${nombreBingo}`}
      onClick={() => setAbierto(false)}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(5, 8, 22, 0.84)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16,
      }}
    >
      <style>{`
        @keyframes feliz2027Entrada {
          from { opacity: 0; transform: translateY(18px) scale(0.94); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes feliz2027Brillo {
          0%, 100% { opacity: 0.35; transform: scale(0.85) rotate(0deg); }
          50% { opacity: 1; transform: scale(1.2) rotate(18deg); }
        }
        @keyframes feliz2027Pulso {
          0%, 100% { box-shadow: 0 0 0 3px rgba(251,191,36,.35), 0 0 26px rgba(251,191,36,.45); }
          50% { box-shadow: 0 0 0 6px rgba(253,224,71,.45), 0 0 36px rgba(253,224,71,.65); }
        }
        .feliz2027-card { animation: feliz2027Entrada .42s cubic-bezier(.22,1,.36,1) both; }
        .feliz2027-star { animation: feliz2027Brillo 2.4s ease-in-out infinite; pointer-events: none; user-select: none; }
        .feliz2027-logo { animation: feliz2027Pulso 3s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .feliz2027-card, .feliz2027-star, .feliz2027-logo { animation: none !important; }
        }
      `}</style>
      <div
        className="feliz2027-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 420,
          maxHeight: '92vh',
          overflowY: 'auto',
          borderRadius: 26,
          padding: '28px 24px 24px',
          textAlign: 'center',
          color: '#f8fafc',
          background: 'radial-gradient(circle at 50% 0%, rgba(251,191,36,0.22) 0%, rgba(23,22,66,0.96) 44%, #0b102c 100%)',
          border: '2px solid rgba(251, 191, 36, 0.85)',
          boxShadow: '0 0 46px rgba(251, 191, 36, 0.28), 0 24px 64px rgba(0, 0, 0, 0.72), inset 0 0 0 1px rgba(254, 243, 199, 0.18)',
        }}
      >
        <button
          type="button"
          onClick={() => setAbierto(false)}
          aria-label="Cerrar saludo de Año Nuevo"
          style={{
            position: 'absolute', top: 12, right: 12, width: 34, height: 34,
            borderRadius: '50%', border: '1px solid rgba(251,191,36,0.45)',
            background: 'rgba(15, 23, 42, 0.72)', color: '#fde68a',
            fontSize: 16, fontWeight: 900, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >✕</button>

        {estrellas.map((st, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="feliz2027-star"
            style={{
              position: 'absolute', top: st.top, left: st.left, right: st.right, bottom: st.bottom,
              fontSize: st.tam, color: '#fde047', animationDelay: st.delay,
              textShadow: '0 0 10px rgba(253,224,71,0.85)',
            }}
          >✦</span>
        ))}

        <div
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            padding: '5px 14px', borderRadius: 999,
            background: 'rgba(251, 191, 36, 0.16)',
            border: '1px solid rgba(253, 224, 71, 0.55)',
            color: '#fde68a', fontSize: 11, fontWeight: 800,
            letterSpacing: '0.16em', textTransform: 'uppercase',
            marginBottom: 16,
          }}
        >
          🎆 Bienvenido 2027 🎆
        </div>

        {!logoError && (
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
            <div
              className="feliz2027-logo"
              style={{
                width: 90, height: 90, borderRadius: '50%', padding: 4,
                background: 'linear-gradient(135deg, #fef08a, #f59e0b, #fde047)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              <img
                src={logoSrc}
                alt={nombreBingo}
                onError={() => setLogoError(true)}
                style={{
                  width: '100%', height: '100%', borderRadius: '50%',
                  objectFit: 'cover', background: '#0f172a',
                }}
              />
            </div>
          </div>
        )}

        <div style={{ fontSize: 'clamp(1.15rem, 4.8vw, 1.45rem)', fontWeight: 800, color: '#fef3c7', letterSpacing: '0.02em', lineHeight: 1.2 }}>
          ¡Feliz Año Nuevo
        </div>
        <div
          style={{
            fontSize: 'clamp(2.6rem, 12vw, 3.6rem)',
            fontWeight: 900,
            lineHeight: 1.05,
            margin: '2px 0 12px',
            background: 'linear-gradient(180deg, #fffbeb 0%, #fde047 45%, #f59e0b 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            filter: 'drop-shadow(0 4px 14px rgba(245,158,11,0.45))',
          }}
        >
          2027!
        </div>

        <p style={{ fontSize: 15, lineHeight: 1.55, color: '#e2e8f0', margin: '0 auto 14px', maxWidth: 340 }}>
          Gracias por ser parte de la familia de <strong style={{ color: '#fde047' }}>{nombreBingo}</strong>.
          Que este nuevo año llegue lleno de salud, bendiciones, alegrías y muchísimos{' '}
          <strong style={{ color: '#fde047' }}>¡BINGOS!</strong> para ti y los tuyos.
        </p>

        <div
          style={{
            height: 1,
            width: '72%',
            margin: '14px auto',
            background: 'linear-gradient(90deg, transparent, rgba(251,191,36,0.7), transparent)',
          }}
        />

        <div style={{ fontSize: 13, fontWeight: 700, color: '#fde68a', marginBottom: 18 }}>
          🥂 Con cariño, el equipo de {nombreBingo}
        </div>

        <button
          type="button"
          onClick={() => setAbierto(false)}
          style={{
            width: '100%',
            padding: '13px 18px',
            borderRadius: 16,
            border: 'none',
            background: 'linear-gradient(90deg, #f59e0b 0%, #fde047 50%, #f59e0b 100%)',
            color: '#1c1917',
            fontSize: 15,
            fontWeight: 900,
            letterSpacing: '0.03em',
            textTransform: 'uppercase',
            cursor: 'pointer',
            boxShadow: '0 8px 24px rgba(245, 158, 11, 0.42)',
          }}
        >
          🎉 ¡Gracias! Entrar al Bingo
        </button>
      </div>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <SettingsProvider>
        <Root />
        <TarjetaFelizAnio2027 />
      </SettingsProvider>
    </AuthProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
