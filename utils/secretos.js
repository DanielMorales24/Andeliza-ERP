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

// Un código aleatorio para un enlace (Semana 9, ADR-005): 24 bytes en base64url, 32 caracteres de A-Z, a-z, 0-9, _ y -,
// que es lo que Telegram acepta en el parámetro start de un enlace (hasta 64). No se puede adivinar ni recorrer.
const codigoAleatorio = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

// La huella que se guarda en la base en lugar del código (64 caracteres hexadecimales)
const huellaHex = (texto) => crypto.createHash('sha256').update(String(texto), 'utf8').digest('hex');

module.exports = { coincide, codigoAleatorio, huellaHex };
