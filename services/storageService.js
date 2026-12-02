// Imágenes (fotos de productos y logo del negocio) en Supabase Storage. Se usa SUPABASE_KEY (la Secret Key),
// así que esto SOLO corre en el servidor: la llave nunca llega al navegador.
//
// Validación estricta ANTES de subir (Semana 8, docs/seguridad.md). Ningún archivo llega a Supabase si no pasa:
//   1. El tipo declarado (req.file.mimetype) es exactamente image/jpeg, image/png o image/webp.
//   2. Pesa menos de 3 MB (3000000 bytes).
//   3. El contenido empieza con la firma real de ese formato: un HTML, un SVG o un script renombrado a .jpg no pasa,
//      aunque el navegador lo declare como imagen.
//   4. Se guarda con un nombre nuevo (UUID) y la extensión del tipo validado. El nombre original no se usa nunca,
//      así que no puede pisar otro archivo ni colar una extensión ejecutable.
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { ErrorValidacion } = require('../utils/validar');

const BUCKET = process.env.SUPABASE_BUCKET || 'productos';
const TIPOS_PERMITIDOS = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
const TAMANO_MAXIMO = 3000000;   // bytes: el archivo debe pesar MENOS que esto
const EXTENSIONES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const NOMBRES = { 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WebP' };

// Firma de cada formato (los primeros bytes del archivo)
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FIRMAS = {
  'image/jpeg': (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.length >= 8 && b.subarray(0, 8).equals(FIRMA_PNG),
  'image/webp': (b) => b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
};

let cliente = null;
let bucketListo = false;

function listaDeTipos(tipos) {
  const nombres = tipos.map((t) => NOMBRES[t]);
  return nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} o ${nombres[nombres.length - 1]}` : nombres[0];
}

// Revisa el archivo que entrega multer (req.file). Devuelve { tipo, extension } o lanza ErrorValidacion.
// opciones.tipos restringe aún más los formatos (el logo solo admite PNG y JPG porque el PDF no lee WebP).
function validarImagen(archivo, opciones = {}) {
  const tipos = (opciones.tipos || TIPOS_PERMITIDOS).filter((t) => TIPOS_PERMITIDOS.includes(t));
  if (!archivo || !Buffer.isBuffer(archivo.buffer)) throw new ErrorValidacion('No llegó ninguna imagen.');

  const tipo = archivo.mimetype;
  if (typeof tipo !== 'string' || !tipos.includes(tipo)) {
    throw new ErrorValidacion(`La imagen debe ser ${listaDeTipos(tipos)}.`);
  }

  const tamano = Number.isFinite(archivo.size) ? archivo.size : archivo.buffer.length;
  if (archivo.buffer.length === 0 || tamano === 0) throw new ErrorValidacion('El archivo está vacío.');
  if (tamano >= TAMANO_MAXIMO || archivo.buffer.length >= TAMANO_MAXIMO) {
    throw new ErrorValidacion('La imagen debe pesar menos de 3 MB.');
  }

  if (!FIRMAS[tipo](archivo.buffer)) {
    throw new ErrorValidacion(`El archivo no es una imagen ${NOMBRES[tipo]} válida. Ábrelo en un editor de imágenes y guárdalo de nuevo como ${listaDeTipos(tipos)}.`);
  }
  return { tipo, extension: EXTENSIONES[tipo] };
}

// Nombre con el que se guarda: un UUID aleatorio y la extensión del tipo ya validado
function nombreSeguro(extension) {
  return `${crypto.randomUUID()}.${extension}`;
}

function obtenerCliente() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
    throw new ErrorValidacion('Para subir imágenes falta configurar SUPABASE_URL y SUPABASE_KEY en el servidor.');
  }
  if (!cliente) {
    cliente = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cliente;
}

// Si el bucket no existe se crea (público: las fotos se muestran sin firmar la URL)
async function asegurarBucket() {
  if (bucketListo) return;
  const sb = obtenerCliente();

  const { data } = await sb.storage.getBucket(BUCKET);
  if (!data) {
    const { error } = await sb.storage.createBucket(BUCKET, {
      public: true,
      fileSizeLimit: TAMANO_MAXIMO,
      allowedMimeTypes: [...TIPOS_PERMITIDOS],
    });
    if (error && !/already exists|duplicate/i.test(error.message)) {
      throw new Error(`No se pudo preparar el almacenamiento de imágenes (bucket "${BUCKET}"): ${error.message}`);
    }
  }
  bucketListo = true;
}

// Valida y sube la imagen que entrega multer (req.file). Devuelve su URL pública.
async function subirImagen(archivo, opciones = {}) {
  const { tipo, extension } = validarImagen(archivo, opciones);   // primero se valida: nada inválido sale del servidor

  await asegurarBucket();
  const sb = obtenerCliente();
  const ruta = nombreSeguro(extension);

  const { error } = await sb.storage.from(BUCKET).upload(ruta, archivo.buffer, {
    contentType: tipo,           // el tipo validado, no el que diga el nombre del archivo
    cacheControl: '31536000',    // el nombre cambia en cada subida, se puede cachear un año
    upsert: false,               // nunca reemplaza un archivo existente
  });
  if (error) throw new Error(`No se pudo subir la imagen: ${error.message}`);

  return sb.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
}

// Borra una imagen a partir de su URL pública. Si falla solo se registra: no es crítico.
async function eliminarImagen(url) {
  try {
    if (!url) return;
    const marca = `/${BUCKET}/`;
    const i = url.indexOf(marca);
    if (i === -1) return;
    const ruta = decodeURIComponent(url.slice(i + marca.length).split('?')[0]);
    const { error } = await obtenerCliente().storage.from(BUCKET).remove([ruta]);
    if (error) console.error('[storage] no se pudo borrar la imagen:', error.message);
  } catch (err) {
    console.error('[storage] no se pudo borrar la imagen:', err.message);
  }
}

module.exports = { subirImagen, eliminarImagen, validarImagen, nombreSeguro, TIPOS_PERMITIDOS, TAMANO_MAXIMO };
