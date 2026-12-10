// Versionado de assets de public/ según el hash de su contenido (cache busting, Semana 9, PWA):
//   asset('/js/pos.js')  ->  '/js/pos.js?v=3f2a9c1e04'
// El Service Worker guarda los assets con "cache-first": la primera vez los baja y después los sirve
// desde la caché sin preguntar al servidor. Para que un despliegue nunca deje JavaScript viejo, cada
// archivo se pide con la huella de su contenido: si el archivo cambia, cambia la dirección y la caché
// la trata como un archivo nuevo. Si no cambia, la dirección es la misma en todas las instancias de Vercel.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PUBLICO = path.join(__dirname, '..', 'public');

// En producción los archivos no cambian mientras la instancia vive: la huella se calcula una sola vez.
// En desarrollo se recalcula en cada página para que un cambio en public/ se vea sin reiniciar.
const memorizar = process.env.NODE_ENV === 'production';
const huellas = new Map();

// Huella de 10 caracteres del contenido, o null si el archivo no existe o está fuera de public/
function huella(ruta) {
  if (memorizar && huellas.has(ruta)) return huellas.get(ruta);
  let valor = null;
  try {
    const archivo = path.join(PUBLICO, String(ruta).split('?')[0].replace(/^\/+/, ''));
    if (archivo.startsWith(PUBLICO + path.sep)) {
      valor = crypto.createHash('sha256').update(fs.readFileSync(archivo)).digest('hex').slice(0, 10);
    }
  } catch (_) {
    valor = null;   // si no existe se usa la dirección sin versión: nunca rompe la página
  }
  if (memorizar) huellas.set(ruta, valor);
  return valor;
}

function asset(ruta) {
  const v = huella(ruta);
  return v ? `${ruta}?v=${v}` : ruta;
}

module.exports = { asset, huella, PUBLICO };
