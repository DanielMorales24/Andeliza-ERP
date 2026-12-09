// Foco: APLICACIÓN INSTALABLE (Semana 9). El manifiesto lleva el nombre y el color de cada negocio, y cada
// asset se pide con la huella de su contenido para que el Service Worker nunca sirva JavaScript viejo.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { armarManifiesto, nombreCorto } = require('../../controllers/pwa');
const { asset } = require('../../utils/assets');
const BASE = require('../../public/manifest.json');

const negocio = (nombre, primario = '#1B4332') => ({ nombre, colores: { primario, acento: '#D8F3DC', acentoFuerte: '#2D6A4F' } });

describe('nombreCorto: lo que cabe bajo el ícono (12 caracteres)', () => {
  test.each([
    ['JCL Sport', 'JCL Sport'],
    ['Floristería Las Flores', 'Floristería'],
    ['Las Flores de Tegucigalpa', 'Las Flores'],
    ['Comercializadora', 'Comercializa'],
    ['  Mi   Tienda  ', 'Mi Tienda'],
    ['', ''],
    // Sin palabras de enlace sueltas al final
    ['Negocio de Pruebas', 'Negocio'],
    ['Tienda y Bazar Central', 'Tienda'],
    ['Ferretería La Económica', 'Ferretería'],
    ['Papelería del Centro', 'Papelería'],
  ])('%p -> %p', (nombre, esperado) => {
    expect(nombreCorto(nombre)).toBe(esperado);
    expect(nombreCorto(nombre).length).toBeLessThanOrEqual(12);
  });
});

describe('armarManifiesto', () => {
  test('con nombre propio, el negocio se instala con su nombre y su color', () => {
    // Actuar
    const m = armarManifiesto(negocio('Floristería Las Flores'));
    // Comprobar
    expect(m.name).toBe('Floristería Las Flores');
    expect(m.short_name).toBe('Floristería');
    expect(m.theme_color).toBe('#1B4332');
    expect(m.description).toMatch(/Floristería Las Flores/);
  });

  test('sin nombre propio (antes del asistente inicial) se instala como Andeliza ERP', () => {
    const m = armarManifiesto(negocio('Mi Negocio', '#1E40AF'));
    expect([m.name, m.short_name]).toEqual(['Andeliza ERP', 'Andeliza']);
  });

  test('conserva lo que exige la instalación: pantalla completa, inicio, alcance e íconos de 192 y 512', () => {
    const m = armarManifiesto(negocio('JCL Sport'));
    expect(m).toMatchObject({ id: '/', start_url: '/', scope: '/', display: 'standalone', lang: 'es-HN' });
    const tamanos = m.icons.map((i) => `${i.sizes} ${i.purpose}`);
    expect(tamanos).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  });

  test('los íconos van con la huella de su contenido', () => {
    const m = armarManifiesto(negocio('JCL Sport'));
    m.icons.forEach((icono, i) => expect(icono.src).toMatch(new RegExp(`^${BASE.icons[i].src.replace(/\./g, '\\.')}\\?v=[0-9a-f]{10}$`)));
  });

  test('no modifica la base (public/manifest.json) entre un negocio y otro', () => {
    armarManifiesto(negocio('JCL Sport'));
    expect(BASE.name).toBe('Andeliza ERP');
    expect(BASE.icons[0].src).toBe('/icons/icon-192.png');
  });
});

describe('asset: versión por la huella del contenido', () => {
  test('agrega ?v= con los 10 primeros caracteres del SHA-256 del archivo', () => {
    const contenido = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'css', 'app.css'));
    const huella = crypto.createHash('sha256').update(contenido).digest('hex').slice(0, 10);
    expect(asset('/css/app.css')).toBe(`/css/app.css?v=${huella}`);
  });

  test('el mismo archivo siempre da la misma dirección (todas las instancias de Vercel coinciden)', () => {
    expect(asset('/js/pos.js')).toBe(asset('/js/pos.js'));
  });

  test('un archivo que no existe queda sin versión (la página no se rompe)', () => {
    expect(asset('/js/no-existe.js')).toBe('/js/no-existe.js');
  });

  test('nada fuera de public/ se lee', () => {
    expect(asset('/../app.js')).toBe('/../app.js');
    expect(asset('/../../.env')).toBe('/../../.env');
  });
});
