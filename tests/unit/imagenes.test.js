// Foco: SEGURIDAD (Semana 8). Ningún archivo llega a Supabase Storage sin pasar la validación estricta:
// tipo declarado exacto, peso menor a 3 MB, firma real del contenido y nombre nuevo con UUID.
process.env.SUPABASE_URL = '';   // sin credenciales: estas pruebas nunca se conectan a Supabase
process.env.SUPABASE_KEY = '';
const Storage = require('../../services/storageService');

// Cabeceras mínimas de cada formato, rellenas hasta el tamaño pedido
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const HTML = Buffer.from('<html><body><script>alert(document.cookie)</script></body></html>');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');

const conTamano = (cabecera, bytes) => Buffer.concat([cabecera, Buffer.alloc(Math.max(0, bytes - cabecera.length))]);
const archivo = (buffer, mimetype, extra = {}) => ({ buffer, mimetype, size: buffer.length, originalname: 'foto.jpg', ...extra });

describe('validarImagen: tipo declarado', () => {
  test.each([
    ['image/jpeg', JPG, 'jpg'],
    ['image/png', PNG, 'png'],
    ['image/webp', WEBP, 'webp'],
  ])('acepta %s con su contenido real y devuelve su extensión', (tipo, contenido, extension) => {
    expect(Storage.validarImagen(archivo(contenido, tipo))).toEqual({ tipo, extension });
  });

  test.each([
    'image/svg+xml', 'text/html', 'image/gif', 'application/pdf', 'application/octet-stream',
    'image/jpg', 'IMAGE/JPEG', 'image/jpeg; charset=utf-8', '', undefined,
  ])('rechaza el tipo %p (solo image/jpeg, image/png e image/webp, escritos exactamente así)', (tipo) => {
    expect(() => Storage.validarImagen(archivo(JPG, tipo))).toThrow('La imagen debe ser JPG, PNG o WebP.');
  });

  test('el logo solo admite PNG y JPG: WebP se rechaza aunque sea válido', () => {
    expect(() => Storage.validarImagen(archivo(WEBP, 'image/webp'), { tipos: ['image/png', 'image/jpeg'] }))
      .toThrow('La imagen debe ser PNG o JPG.');
  });

  test('una lista de tipos no puede ampliar la lista permitida', () => {
    expect(() => Storage.validarImagen(archivo(SVG, 'image/svg+xml'), { tipos: ['image/svg+xml', 'image/png'] }))
      .toThrow('La imagen debe ser PNG.');
  });
});

describe('validarImagen: peso menor a 3 MB (3000000 bytes)', () => {
  test('el límite es exactamente 3000000 bytes', () => {
    expect(Storage.TAMANO_MAXIMO).toBe(3000000);
  });

  test('acepta 2999999 bytes', () => {
    expect(Storage.validarImagen(archivo(conTamano(JPG, 2999999), 'image/jpeg')).extension).toBe('jpg');
  });

  test.each([3000000, 3000001, 4500000])('rechaza %i bytes', (bytes) => {
    expect(() => Storage.validarImagen(archivo(conTamano(PNG, bytes), 'image/png'))).toThrow('La imagen debe pesar menos de 3 MB.');
  });

  test('no confía en el tamaño declarado: mide el contenido', () => {
    const grande = conTamano(JPG, 3000000);
    expect(() => Storage.validarImagen(archivo(grande, 'image/jpeg', { size: 1000 }))).toThrow('menos de 3 MB');
  });

  test('rechaza un archivo vacío', () => {
    expect(() => Storage.validarImagen(archivo(Buffer.alloc(0), 'image/png'))).toThrow('El archivo está vacío.');
  });
});

describe('validarImagen: el contenido debe coincidir con el tipo declarado', () => {
  test.each([
    ['un HTML con script disfrazado de JPG', HTML, 'image/jpeg', 'no es una imagen JPG válida'],
    ['un SVG con script disfrazado de PNG', SVG, 'image/png', 'no es una imagen PNG válida'],
    ['un PNG declarado como JPG', PNG, 'image/jpeg', 'no es una imagen JPG válida'],
    ['un JPG declarado como WebP', JPG, 'image/webp', 'no es una imagen WebP válida'],
    ['un RIFF que no es WebP (audio WAV)', Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt '), 'image/webp', 'no es una imagen WebP válida'],
  ])('rechaza %s', (_caso, contenido, tipo, mensaje) => {
    expect(() => Storage.validarImagen(archivo(contenido, tipo))).toThrow(mensaje);
  });

  test('rechaza lo que no es un archivo de multer', () => {
    expect(() => Storage.validarImagen(null)).toThrow('No llegó ninguna imagen.');
    expect(() => Storage.validarImagen({ mimetype: 'image/png', size: 10 })).toThrow('No llegó ninguna imagen.');
  });
});

describe('nombre con el que se guarda', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/;

  test('es un UUID aleatorio con la extensión del tipo validado', () => {
    expect(Storage.nombreSeguro('png')).toMatch(UUID);
  });

  test('nunca se repite', () => {
    const nombres = new Set(Array.from({ length: 500 }, () => Storage.nombreSeguro('jpg')));
    expect(nombres.size).toBe(500);
  });
});

describe('subirImagen valida ANTES de contactar a Supabase', () => {
  test('un archivo inválido se rechaza por su contenido, sin llegar a pedir el almacenamiento', async () => {
    await expect(Storage.subirImagen(archivo(HTML, 'image/png'))).rejects.toThrow('no es una imagen PNG válida');
  });

  test('un archivo válido pasa la validación y recién entonces se intenta usar el almacenamiento', async () => {
    // Sin credenciales, el siguiente paso falla: eso demuestra que la validación ya se cumplió
    await expect(Storage.subirImagen(archivo(PNG, 'image/png'))).rejects.toThrow('falta configurar SUPABASE_URL');
  });
});
