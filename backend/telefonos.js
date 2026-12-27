// telefonos.js — Normalizar y validar números de WhatsApp (los usa el login del jugador y la edición del admin).
// `cod` = código telefónico del país elegido (por defecto 58, Venezuela). Venezuela se guarda como siempre
// (04121234567, así los registros viejos siguen valiendo); cualquier otro país en formato internacional sin
// "+" (código + número, ej. 573001234567; el 0 inicial del número nacional se quita).
function normalizarTelefono(t, cod) {
  const crudo = String(t || '').trim();
  let d = crudo.replace(/\D/g, '');
  const pais = String(cod || '58').replace(/\D/g, '').slice(0, 3) || '58';
  if (pais === '58') {
    if (d.startsWith('58') && d.length >= 12) d = '0' + d.slice(2);
    if (d.length === 10 && !d.startsWith('0')) d = '0' + d;
    return d;
  }
  if (crudo.startsWith('+') && d.startsWith(pais)) d = d.slice(pais.length); // lo escribió con el +código
  d = d.replace(/^0+/, '');
  return d.length >= 6 ? pais + d : '';
}
// Venezuela: 10-11 dígitos; otros países: código + número, hasta 15 dígitos en total (estándar E.164).
const telefonoValido = (w, cod) => (String(cod || '58') === '58' ? /^\d{10,11}$/.test(w) : /^\d{8,15}$/.test(w));

module.exports = { normalizarTelefono, telefonoValido };
