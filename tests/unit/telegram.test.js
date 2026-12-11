// Foco: AVISOS POR TELEGRAM (Semana 9, ADR-004), las piezas que no tocan la base.
//   - services/telegramService.js: envía con fetch nativo, nunca lanza, tiene tiempo límite de 3 s, sin token
//     no hace nada y ningún mensaje de error ni log lleva el token. Telegram se simula: ninguna prueba sale a
//     internet.
//   - utils/telefono.js: el mismo número escrito de varias formas llega a la misma forma (con el código del país).
//   - utils/secretos.js: la comparación de los secretos del webhook y del cron.
//   - utils/segundoPlano.js y utils/errores.js (motivo): el trabajo después de responder y los logs de una línea.
const Telegram = require('../../services/telegramService');
const { normalizarTelefono, enmascararTelefono } = require('../../utils/telefono');
const { coincide } = require('../../utils/secretos');
const { enSegundoPlano } = require('../../utils/segundoPlano');
const { motivo } = require('../../utils/errores');

const TOKEN = '123456:token-de-prueba-que-nunca-debe-salir';

// Respuesta como las de la Bot API
const responde = (cuerpo, estado = 200) => jest.fn(async () => ({ ok: estado >= 200 && estado < 300, status: estado, json: async () => cuerpo }));
const exito = () => responde({ ok: true, result: { message_id: 7 } });
const enviado = (fetch, i = 0) => ({ url: fetch.mock.calls[i][0], opciones: fetch.mock.calls[i][1], datos: JSON.parse(fetch.mock.calls[i][1].body) });
const textoDeLogs = (espia) => espia.mock.calls.map((c) => c.join(' ')).join('\n');

let espiaError;
beforeEach(() => {
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  espiaError = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  delete process.env.TELEGRAM_BOT_TOKEN;
  espiaError.mockRestore();
  jest.useRealTimers();
});

describe('telegramService: envío correcto', () => {
  test('un POST a sendMessage con el chat y el texto plano, sin vista previa de enlaces', async () => {
    // Preparar
    const fetch = exito();
    // Actuar
    const ok = await Telegram.enviarMensaje(5303, 'Hola *mundo* <b>', { fetch });
    // Comprobar
    expect(ok).toBe(true);
    const { url, opciones, datos } = enviado(fetch);
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(opciones.method).toBe('POST');
    expect(opciones.signal).toBeDefined();
    expect(datos).toEqual({ chat_id: '5303', text: 'Hola *mundo* <b>', link_preview_options: { is_disabled: true } });
    expect(datos.parse_mode).toBeUndefined();   // texto plano: un * o un < no cambian el formato
    expect(espiaError).not.toHaveBeenCalled();
  });

  test('el teclado (el botón «Compartir mi número») viaja como reply_markup', async () => {
    const fetch = exito();
    const teclado = { keyboard: [[{ text: 'Compartir mi número', request_contact: true }]] };
    await Telegram.enviarMensaje('99', 'Toca el botón', { fetch, teclado });
    expect(enviado(fetch).datos.reply_markup).toEqual(teclado);
  });

  test('un texto de más de 4096 caracteres (el límite de Telegram) se recorta', async () => {
    const fetch = exito();
    await Telegram.enviarMensaje('99', 'x'.repeat(5000), { fetch });
    expect(enviado(fetch).datos.text).toHaveLength(4096);
  });

  test('con detalle: true devuelve { ok, codigo, motivo }', async () => {
    expect(await Telegram.enviarMensaje('99', 'Hola', { fetch: exito(), detalle: true })).toEqual({ ok: true, codigo: null, motivo: '' });
  });
});

describe('telegramService: sin token, sin chat o sin texto no se envía nada', () => {
  test('sin TELEGRAM_BOT_TOKEN: false, sin llamar a Telegram y sin escribir en los logs', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const fetch = exito();
    expect(Telegram.configurado()).toBe(false);
    expect(await Telegram.enviarMensaje('99', 'Hola', { fetch })).toBe(false);
    expect(await Telegram.enviarMensaje('99', 'Hola', { fetch, detalle: true })).toEqual({ ok: false, codigo: null, motivo: 'sin token' });
    expect(fetch).not.toHaveBeenCalled();
    expect(espiaError).not.toHaveBeenCalled();
  });

  test('un token de puros espacios cuenta como sin token', async () => {
    process.env.TELEGRAM_BOT_TOKEN = '   ';
    expect(Telegram.configurado()).toBe(false);
  });

  test.each([
    ['sin chat', null, 'Hola'],
    ['chat vacío', '  ', 'Hola'],
    ['sin texto', '99', ''],
    ['texto de puros espacios', '99', '   '],
  ])('%s: false sin llamar a Telegram', async (_caso, chat, texto) => {
    const fetch = exito();
    expect(await Telegram.enviarMensaje(chat, texto, { fetch })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('telegramService: si Telegram falla, la aplicación sigue (false, nunca una excepción) y el token no sale', () => {
  test('Telegram rechaza el mensaje (403, la persona bloqueó el bot): false, con el código y la causa', async () => {
    const fetch = responde({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, 403);
    expect(await Telegram.enviarMensaje('99', 'Hola', { fetch })).toBe(false);
    expect(await Telegram.enviarMensaje('99', 'Hola', { fetch, detalle: true }))
      .toEqual({ ok: false, codigo: 403, motivo: 'Forbidden: bot was blocked by the user' });
    expect(textoDeLogs(espiaError)).toContain('[telegram] no se envió el mensaje: Forbidden: bot was blocked by the user');
    expect(textoDeLogs(espiaError)).not.toContain(TOKEN);
  });

  test('una respuesta sin JSON (502 de un proxy): false, con el estado HTTP', async () => {
    const fetch = jest.fn(async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('Unexpected token <'); } }));
    expect(await Telegram.enviarMensaje('99', 'Hola', { fetch, detalle: true })).toEqual({ ok: false, codigo: 502, motivo: 'respondió 502' });
  });

  test('un 200 que no dice ok: true tampoco cuenta como enviado', async () => {
    expect(await Telegram.enviarMensaje('99', 'Hola', { fetch: responde({ result: {} }) })).toBe(false);
  });

  test('la red caída: false, con el código del error y sin la dirección (lleva el token)', async () => {
    const caida = Object.assign(new TypeError(`fetch failed: https://api.telegram.org/bot${TOKEN}/sendMessage`), { cause: { code: 'ECONNRESET' } });
    const fetch = jest.fn(async () => { throw caida; });
    expect(await Telegram.enviarMensaje('99', 'Hola', { fetch, detalle: true })).toEqual({ ok: false, codigo: null, motivo: 'no se pudo conectar (ECONNRESET)' });
    expect(textoDeLogs(espiaError)).toContain('no se pudo conectar (ECONNRESET)');
    expect(textoDeLogs(espiaError)).not.toContain(TOKEN);
  });

  test('un fetch que lanza sin promesa también queda atrapado', async () => {
    const fetch = jest.fn(() => { throw new Error('se rompió'); });
    await expect(Telegram.enviarMensaje('99', 'Hola', { fetch })).resolves.toBe(false);
  });

  test('Telegram colgado: a los 3 s se corta la espera y devuelve false', async () => {
    // Preparar: un fetch que nunca responde, salvo cuando se aborta
    jest.useFakeTimers();
    const fetch = jest.fn((url, { signal }) => new Promise((_, rechazar) => {
      signal.addEventListener('abort', () => rechazar(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));
    // Actuar
    const promesa = Telegram.enviarMensaje('99', 'Hola', { fetch, detalle: true });
    await jest.advanceTimersByTimeAsync(Telegram.TIEMPO_LIMITE_MS);
    // Comprobar
    expect(await promesa).toEqual({ ok: false, codigo: null, motivo: 'no respondió en 3 s' });
  });

  test('llamar() a otro método devuelve el resultado de Telegram (getMe, para verificar el token)', async () => {
    const fetch = responde({ ok: true, result: { username: 'MiBot_bot', is_bot: true } });
    expect(await Telegram.llamar('getMe', {}, { fetch })).toEqual({ ok: true, resultado: { username: 'MiBot_bot', is_bot: true } });
    expect(enviado(fetch).url).toBe(`https://api.telegram.org/bot${TOKEN}/getMe`);
  });
});

describe('utils/telefono: el mismo número, escrito de cualquier forma, llega a la misma forma', () => {
  test.each([
    ['9876-5432', '50498765432'],
    ['98765432', '50498765432'],
    ['+504 9876 5432', '50498765432'],
    ['(504) 9876-5432', '50498765432'],
    ['504-9876-5432', '50498765432'],
    ['0050498765432', '50498765432'],          // "00" internacional
    ['+50498765432', '50498765432'],           // como lo entrega Telegram
    ['+1 (415) 555-0100', '14155550100'],      // otro país: ya trae su código
    ['123456789012345', '123456789012345'],    // 15 dígitos: el máximo internacional
  ])('%s -> %s', (texto, esperado) => {
    expect(normalizarTelefono(texto)).toBe(esperado);
  });

  test.each([
    ['incompleto', '9876-543'],
    ['nueve dígitos (¿una extensión?)', '9876-54321'],
    ['dos números en el mismo campo', '9876-5432 / 2233-4455'],
    ['16 dígitos', '1234567890123456'],
    ['vacío', ''],
    ['sin dígitos', 'no tiene'],
    ['null', null],
    ['undefined', undefined],
  ])('%s: no es un celular (null)', (_caso, texto) => {
    expect(normalizarTelefono(texto)).toBeNull();
  });

  test('el código del país sale de CODIGO_PAIS_TELEFONO (Guatemala: 502), y por defecto es el de Honduras', () => {
    expect(normalizarTelefono('5555-1234', '502')).toBe('50255551234');
    process.env.CODIGO_PAIS_TELEFONO = '+502';
    try {
      expect(normalizarTelefono('5555-1234')).toBe('50255551234');
    } finally {
      delete process.env.CODIGO_PAIS_TELEFONO;
    }
    expect(normalizarTelefono('5555-1234')).toBe('50455551234');
  });

  test('enmascarar deja ver solo el código y los últimos 4 dígitos', () => {
    expect(enmascararTelefono('50498765432')).toBe('504****5432');
    expect(enmascararTelefono('123')).toBe('****');
    expect(enmascararTelefono(null)).toBe('****');
  });
});

describe('utils/secretos: la comparación de los secretos del webhook y del cron', () => {
  test('solo el secreto exacto coincide', () => {
    expect(coincide('s3creto-largo', 's3creto-largo')).toBe(true);
    expect(coincide('s3creto-larga', 's3creto-largo')).toBe(false);
    expect(coincide('s3creto', 's3creto-largo')).toBe(false);          // otro largo: sin excepción de timingSafeEqual
    expect(coincide('S3CRETO-LARGO', 's3creto-largo')).toBe(false);
  });

  test('sin secreto configurado nada coincide, ni siquiera el texto vacío: la ruta nunca queda abierta', () => {
    expect(coincide('', '')).toBe(false);
    expect(coincide('algo', '')).toBe(false);
    expect(coincide(undefined, undefined)).toBe(false);
    expect(coincide('', 's3creto')).toBe(false);
    expect(coincide(['s3creto'], 's3creto')).toBe(false);   // ?token=a&token=b llega como arreglo
  });

  test('un secreto esperado que no es texto no coincide ni con su forma escrita («undefined», «null»)', () => {
    expect(coincide('undefined', undefined)).toBe(false);
    expect(coincide('null', null)).toBe(false);
    expect(coincide('123', 123)).toBe(false);
  });
});

describe('utils/segundoPlano: el trabajo después de responder', () => {
  const CONTEXTO = Symbol.for('@vercel/request-context');
  afterEach(() => { delete globalThis[CONTEXTO]; });

  test('corre el trabajo y devuelve su promesa', async () => {
    const trabajo = jest.fn(async () => 'hecho');
    await expect(enSegundoPlano(trabajo)).resolves.toBe('hecho');
    expect(trabajo).toHaveBeenCalledTimes(1);
  });

  test('nunca lanza: un error queda en el log con el prefijo [segundo-plano], en una línea', async () => {
    await expect(enSegundoPlano(async () => { throw new Error('Telegram no respondió'); })).resolves.toBeUndefined();
    expect(textoDeLogs(espiaError)).toBe('[segundo-plano] falló una tarea después de responder: Telegram no respondió');
  });

  test('en Vercel, la promesa se registra con waitUntil para que la función no se congele antes de terminar', async () => {
    const waitUntil = jest.fn();
    globalThis[CONTEXTO] = { get: () => ({ waitUntil }) };
    const promesa = enSegundoPlano(async () => 'hecho');
    expect(waitUntil).toHaveBeenCalledWith(promesa);
    await promesa;
  });

  test('un contexto de Vercel extraño no rompe nada', async () => {
    globalThis[CONTEXTO] = { get: () => { throw new Error('contexto roto'); } };
    await expect(enSegundoPlano(async () => 'hecho')).resolves.toBe('hecho');
  });
});

describe('utils/errores: motivo() deja una línea en el log', () => {
  test('el mensaje del error, o su código cuando viene vacío (la base caída: AggregateError de pg)', () => {
    expect(motivo(new Error('se cayó'))).toBe('se cayó');
    expect(motivo(Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' }))).toBe('ECONNREFUSED');
    expect(motivo(new AggregateError([Object.assign(new Error(''), { code: 'ETIMEDOUT' })], ''))).toBe('ETIMEDOUT');
    expect(motivo('texto')).toBe('texto');
    expect(motivo(null)).toBe('error desconocido');
  });
});
