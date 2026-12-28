// build.js — Precompila app.jsx (JSX fuente) a app.js (JS plano, minificado).
//
// Antes, index.html cargaba Babel completo desde CDN y traducía app.js
// (JSX crudo) en el navegador de cada jugador, en cada visita — pesado
// sobre todo en celulares de gama baja/media, y el costo crecía con cada
// función nueva agregada al archivo. Este script hace esa traducción UNA
// SOLA VEZ acá (al desplegar), y el navegador solo carga JS ya listo.
//
// Editá siempre app.jsx (la fuente) — nunca app.js a mano, se sobreescribe
// cada vez que se corre este script.
const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');
const { minify } = require('terser');

async function build() {
  const srcPath = path.join(__dirname, 'app.jsx');
  const outPath = path.join(__dirname, 'app.js');
  const source = fs.readFileSync(srcPath, 'utf8');

  const { code: transformed } = babel.transformSync(source, {
    presets: ['@babel/preset-react'],
    filename: 'app.jsx',
    babelrc: false,
    configFile: false,
    compact: false,
  });

  const { code: minified } = await minify(transformed, {
    compress: true,
    mangle: true,
  });

  const banner = '// Generado por build.js a partir de app.jsx — no editar a mano.\n';
  fs.writeFileSync(outPath, banner + minified);
  console.log(`OK: app.jsx (${source.length} bytes) -> app.js (${minified.length} bytes)`);
}

// Tailwind se compila UNA vez aquí (tailwind.css) en vez de ejecutarse en el navegador de cada jugador (el CDN de
// Tailwind pesa ~120 KB, tarda en arrancar y vuelve a escanear la página con cada cambio: muy pesado en celulares).
function buildCss() {
  const { execFileSync } = require('child_process');
  const bin = path.join(__dirname, 'node_modules', '.bin', 'tailwindcss');
  execFileSync(bin, ['-c', 'tailwind.config.js', '-i', 'tailwind.input.css', '-o', 'tailwind.css', '--minify'], { cwd: __dirname, stdio: 'inherit' });
  console.log('OK: tailwind.css');
}

build().then(buildCss).catch((err) => {
  console.error('Error compilando app.jsx:', err);
  process.exit(1);
});
