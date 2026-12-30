// El texto de un PDF de pdfkit, para comprobar lo que de verdad se imprime. Alcanza para las fuentes estándar
// que usa services/pdfService.js: cada línea va en hexadecimal (WinAnsi) dentro de un flujo comprimido.
const zlib = require('zlib');

// [{ texto, altura }]: la altura en puntos desde el borde de abajo de su hoja
function lineasDe(buffer) {
  const lineas = [];
  for (const m of buffer.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let flujo;
    try { flujo = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { continue; }   // imágenes y fuentes
    for (const x of flujo.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm[\s\S]*?\[([^\]]*)\]\s*TJ/g)) {
      lineas.push({ altura: Number(x[1]), texto: [...x[2].matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1], 'hex').toString('latin1')).join('') });
    }
  }
  return lineas;
}
const textoDe = (buffer) => lineasDe(buffer).map((l) => l.texto + '\n').join('');

module.exports = { textoDe, lineasDe };
