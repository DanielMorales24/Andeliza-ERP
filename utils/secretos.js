// Comparación de secretos compartidos (Semana 9): el CRON_SECRET del monitoreo y el secreto del webhook de
// Telegram. Se comparan las huellas SHA-256 con timingSafeEqual: el tiempo de la comparación no depende de
// cuántos caracteres coinciden ni del largo, así que no da pistas para adivinar el secreto.
const crypto = require('crypto');

const huella = (texto) => crypto.createHash('sha256').update(String(texto), 'utf8').digest();

// true solo si el secreto esperado existe y el recibido es exactamente igual
function coincide(recibido, esperado) {
  if (typeof esperado !== 'string' || esperado === '') return false;
  if (typeof recibido !== 'string' || recibido === '') return false;
  return crypto.timingSafeEqual(huella(recibido), huella(esperado));
}

module.exports = { coincide };
