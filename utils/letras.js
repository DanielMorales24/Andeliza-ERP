// Un monto en letras, para la factura (art. 11 del Acuerdo 481-2017): 1138.5 → «MIL CIENTO TREINTA Y OCHO LEMPIRAS CON 50/100».
const HASTA_29 = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE',
  'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS',
  'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const DECENAS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const CENTENAS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

const unir = (...partes) => partes.filter(Boolean).join(' ');

function hasta999(n) {
  if (n === 100) return 'CIEN';
  const resto = n % 100;
  const decena = resto < 30 ? HASTA_29[resto] : unir(DECENAS[Math.floor(resto / 10)], resto % 10 ? `Y ${HASTA_29[resto % 10]}` : '');
  return unir(CENTENAS[Math.floor(n / 100)], decena);
}
function hasta999999(n) {
  const miles = Math.floor(n / 1000);
  return unir(miles === 0 ? '' : (miles === 1 ? 'MIL' : `${hasta999(miles)} MIL`), hasta999(n % 1000));
}

// Hasta 999 999 999 999.99, el máximo que guarda una venta (NUMERIC(14,2))
function enLetras(monto) {
  const centavos = Math.round(Number(monto) * 100);
  const entero = Math.floor(centavos / 100);
  const millones = Math.floor(entero / 1e6);
  const resto = entero % 1e6;
  const texto = entero === 0 ? 'CERO' : unir(
    millones === 0 ? '' : (millones === 1 ? 'UN MILLÓN' : `${hasta999999(millones)} MILLONES`),
    resto === 0 && millones > 0 ? 'DE' : hasta999999(resto)
  );
  return `${texto} ${entero === 1 ? 'LEMPIRA' : 'LEMPIRAS'} CON ${String(centavos % 100).padStart(2, '0')}/100`;
}

module.exports = { enLetras };
