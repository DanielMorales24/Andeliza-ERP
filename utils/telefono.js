// Números de celular normalizados (Semana 9, avisos por Telegram, ADR-004).
//
// El teléfono de un cliente es texto libre (clientes.telefono): "9876-5432", "+504 9876 5432", "(504) 98765432".
// Telegram entrega el número de la cuenta con el código del país ("50498765432" o "+50498765432").
// Para compararlos, los dos se llevan a la misma forma: solo dígitos y con el código del país.
//   - Se quitan los espacios, guiones, paréntesis y el "+"; también el "00" internacional del principio.
//   - 8 dígitos: es un número local y se le antepone el código del país. Honduras, Guatemala, Costa Rica y
//     Nicaragua (las monedas del catálogo) usan números de 8 dígitos.
//   - De 10 a 15 dígitos: ya trae el código del país (15 es el máximo internacional, E.164).
//   - Cualquier otra cosa (un número incompleto, dos números en el mismo campo) no es un celular: null.
// La misma regla está en SQL en models/telegram.js (sqlNormalizado): si cambia aquí, cambia allá.
const CODIGO_PAIS = () => String(process.env.CODIGO_PAIS_TELEFONO || '504').replace(/\D/g, '') || '504';

function normalizarTelefono(texto, codigoPais = CODIGO_PAIS()) {
  if (texto === null || texto === undefined) return null;
  const digitos = String(texto).replace(/\D/g, '').replace(/^00/, '');
  if (digitos.length === 8) return codigoPais + digitos;
  if (digitos.length >= 10 && digitos.length <= 15) return digitos;
  return null;
}

// Para mostrar sin exponer el número completo (en logs y mensajes): 504****5432
function enmascararTelefono(telefono) {
  const t = String(telefono || '');
  if (t.length < 8) return '****';
  return t.slice(0, 3) + '****' + t.slice(-4);
}

module.exports = { normalizarTelefono, enmascararTelefono, CODIGO_PAIS };
