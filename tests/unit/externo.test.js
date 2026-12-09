// Foco: INTEGRACIÓN EXTERNA (Semana 9). El tipo de cambio viene de un servicio ajeno: si responde mal, tarda o
// no existe, la aplicación sigue igual (null, nunca una excepción). Ninguna prueba sale a internet: el
// proveedor se simula con una función fetch falsa.
const Externo = require('../../services/externoService');

const AHORA = Date.UTC(2026, 11, 8, 15, 0, 0);
const HORA = 60 * 60 * 1000;

// Respuesta como la de open.er-api.com
const cuerpoBueno = (tasas = { USD: 1, HNL: 26.876138, GTQ: 7.659456, CRC: 443.52001, NIO: 36.828415 }) => ({
  result: 'success', base_code: 'USD', time_last_update_unix: 1796601751, rates: tasas,
});
const responde = (cuerpo, estado = 200) => jest.fn(async () => ({ ok: estado >= 200 && estado < 300, status: estado, json: async () => cuerpo }));

let espiaError;
beforeEach(() => {
  Externo.reiniciar();
  delete process.env.TIPO_CAMBIO_DESACTIVADO;
  espiaError = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  espiaError.mockRestore();
  jest.useRealTimers();
});

describe('respuesta correcta del proveedor', () => {
  test('lempira: USD → HNL con 4 decimales, fecha de actualización y fuente', async () => {
    // Preparar
    const fetch = responde(cuerpoBueno());
    // Actuar
    const r = await Externo.tipoCambio('L', { fetch, ahora: AHORA });
    // Comprobar
    expect(r).toEqual({
      de: 'USD', a: 'HNL', moneda: 'L', tasa: 26.8761, actualizado: new Date(1796601751 * 1000),
      fuente: { nombre: 'ExchangeRate-API', url: 'https://www.exchangerate-api.com' },
    });
  });

  test('la consulta es un GET a la dirección fija, con tiempo límite y sin datos del negocio', async () => {
    const fetch = responde(cuerpoBueno());
    await Externo.tipoCambio('L', { fetch, ahora: AHORA });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetch.mock.calls[0];
    expect(url).toBe(Externo.URL_API);
    expect(opciones.signal).toBeDefined();
    expect(opciones.method).toBeUndefined();   // GET
    expect(opciones.body).toBeUndefined();
  });

  test.each([['Q', 'GTQ', 7.6595], ['₡', 'CRC', 443.52], ['C$', 'NIO', 36.8284]])('la moneda %s usa %s', async (moneda, codigo, tasa) => {
    const r = await Externo.tipoCambio(moneda, { fetch: responde(cuerpoBueno()), ahora: AHORA });
    expect([r.a, r.tasa]).toEqual([codigo, tasa]);
  });

  test('el dólar o una moneda desconocida no tienen tipo de cambio, y no se consulta nada', async () => {
    const fetch = responde(cuerpoBueno());
    expect(await Externo.tipoCambio('$', { fetch, ahora: AHORA })).toBeNull();
    expect(await Externo.tipoCambio('XYZ', { fetch, ahora: AHORA })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('caché de 6 horas', () => {
  test('dentro de las 6 h no se vuelve a consultar; después, sí', async () => {
    const fetch = responde(cuerpoBueno());
    await Externo.tipoCambio('L', { fetch, ahora: AHORA });
    await Externo.tipoCambio('L', { fetch, ahora: AHORA + 5 * HORA });
    await Externo.tipoCambio('Q', { fetch, ahora: AHORA + 5 * HORA });   // una consulta sirve a todas las monedas
    expect(fetch).toHaveBeenCalledTimes(1);
    await Externo.tipoCambio('L', { fetch, ahora: AHORA + 6 * HORA + 1 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('dos visitas al mismo tiempo comparten una sola consulta', async () => {
    const fetch = responde(cuerpoBueno());
    const [a, b] = await Promise.all([Externo.tipoCambio('L', { fetch, ahora: AHORA }), Externo.tipoCambio('L', { fetch, ahora: AHORA })]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a.tasa).toBe(b.tasa);
  });

  test('si una consulta posterior falla, se sigue mostrando el último dato bueno con su fecha', async () => {
    await Externo.tipoCambio('L', { fetch: responde(cuerpoBueno()), ahora: AHORA });
    const r = await Externo.tipoCambio('L', { fetch: responde({}, 503), ahora: AHORA + 7 * HORA });
    expect(r.tasa).toBe(26.8761);
    expect(r.actualizado).toEqual(new Date(1796601751 * 1000));
  });
});

describe('el servicio ajeno falla: nunca tumba la aplicación', () => {
  test.each([
    ['responde 500', () => responde({}, 500)],
    ['el JSON no se puede leer', () => jest.fn(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } }))],
    ['dice que hubo un error', () => responde({ result: 'error', 'error-type': 'unsupported-code' })],
    ['no trae tasas', () => responde({ result: 'success' })],
    ['no hay red', () => jest.fn(async () => { throw new TypeError('fetch failed'); })],
    ['fetch lanza antes de devolver una promesa', () => jest.fn(() => { throw new Error('boom'); })],
  ])('%s → null', async (_caso, crear) => {
    expect(await Externo.tipoCambio('L', { fetch: crear(), ahora: AHORA })).toBeNull();
    expect(espiaError).toHaveBeenCalled();
  });

  test.each([[0], [-1], ['abc'], [null]])('una tasa inválida (%p) → null', async (tasa) => {
    expect(await Externo.tipoCambio('L', { fetch: responde(cuerpoBueno({ HNL: tasa })), ahora: AHORA })).toBeNull();
  });

  test('si el proveedor no responde, se corta a los 3 s', async () => {
    jest.useFakeTimers();
    // Preparar: un fetch que solo termina cuando lo abortan
    const lento = jest.fn((url, { signal }) => new Promise((_, rechazar) => {
      signal.addEventListener('abort', () => rechazar(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })));
    }));
    // Actuar
    const pendiente = Externo.tipoCambio('L', { fetch: lento, ahora: AHORA });
    await jest.advanceTimersByTimeAsync(Externo.TIEMPO_LIMITE_MS);
    // Comprobar
    expect(await pendiente).toBeNull();
    expect(espiaError.mock.calls[0].join(' ')).toMatch(/no respondió en 3 s/);
  });

  test('después de una falla no se insiste en cada visita: se reintenta a los 10 minutos', async () => {
    const falla = responde({}, 500);
    await Externo.tipoCambio('L', { fetch: falla, ahora: AHORA });
    await Externo.tipoCambio('L', { fetch: falla, ahora: AHORA + 9 * 60 * 1000 });
    expect(falla).toHaveBeenCalledTimes(1);
    const bueno = responde(cuerpoBueno());
    expect((await Externo.tipoCambio('L', { fetch: bueno, ahora: AHORA + Externo.REINTENTO_MS + 1 })).tasa).toBe(26.8761);
  });

  test('ni siquiera una falla inesperada dentro del servicio se escapa: null', async () => {
    const opciones = { ahora: AHORA, get fetch() { throw new Error('falla inesperada'); } };
    await expect(Externo.tipoCambio('L', opciones)).resolves.toBeNull();
    expect(espiaError.mock.calls[0].join(' ')).toMatch(/error inesperado/);
  });

  test('sin fetch disponible → null', async () => {
    expect(await Externo.tipoCambio('L', { fetch: 'no es una función', ahora: AHORA })).toBeNull();
  });

  test('con TIPO_CAMBIO_DESACTIVADO=1 no se consulta nada (así corren las pruebas de integración)', async () => {
    process.env.TIPO_CAMBIO_DESACTIVADO = '1';
    const fetch = responde(cuerpoBueno());
    expect(await Externo.tipoCambio('L', { fetch, ahora: AHORA })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
