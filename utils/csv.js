// Generador de CSV propio, sin dependencias (Semana 9: exportación de estadísticas).
//
//   - RFC 4180: los campos con coma, comillas o saltos de línea van entre comillas, y las comillas se duplican.
//     Las líneas terminan en CRLF.
//   - Empieza con el BOM de UTF-8: sin él, Excel abre las tildes y la ñ como caracteres raros.
//   - Protección contra inyección de fórmulas (OWASP "CSV Injection"): Excel y LibreOffice ejecutan como fórmula
//     una celda que empieza con = + - @ (o tabulador o retorno). Un cliente llamado =HYPERLINK("http://…") se
//     convertiría en un enlace activo en la computadora de quien abre el archivo. Esos textos se exportan con un
//     apóstrofo delante, que la hoja de cálculo muestra como texto. Los NÚMEROS no se tocan: un margen negativo
//     (-25.50) tiene que seguir siendo un número.
const BOM = '﻿';
const FIN = '\r\n';
const PELIGROSO = /^[=+\-@\t\r]/;
const NUMERICO = /^-?\d+(\.\d+)?$/;

// Un número ya formateado (p. ej. 2 decimales). Se escribe tal cual, sin la protección de los textos.
class Numero {
  constructor(texto) { this.texto = texto; }
}

// Monto con 2 decimales: 1234.5 -> 1234.50. Lo que no es número queda vacío. Nunca "-0.00".
function decimal(valor, decimales = 2) {
  if (valor === null || valor === undefined || valor === '') return '';
  const n = Number(valor);
  if (!Number.isFinite(n)) return '';
  const texto = n.toFixed(decimales);
  return new Numero(Number(texto) === 0 ? (0).toFixed(decimales) : texto);
}

function celda(valor) {
  if (valor === null || valor === undefined) return '';
  if (valor instanceof Numero) return NUMERICO.test(valor.texto) ? valor.texto : celda(String(valor.texto));
  if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor) : '';
  let texto = String(valor);
  if (PELIGROSO.test(texto)) texto = `'${texto}`;
  if (/[",\r\n]/.test(texto)) texto = `"${texto.replace(/"/g, '""')}"`;
  return texto;
}

const fila = (valores) => valores.map(celda).join(',');

// encabezados: ['Fecha', 'Total', ...]   filas: [[...], [...]]
function generar(encabezados, filas) {
  return BOM + [encabezados, ...filas].map(fila).join(FIN) + FIN;
}

module.exports = { generar, celda, fila, decimal, Numero, BOM };
