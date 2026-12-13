// Foco: ALERTAS A LOS ADMINISTRADORES Y BASE CAÍDA SIN CRON (Semana 9, ADR-005), las piezas que no necesitan la base.
//   - utils/secretos.js: el código de un solo uso del enlace del dueño no se puede adivinar y cabe en un enlace de
//     Telegram; en la base solo va su huella.
//   - utils/errores.js (esFallaDeConexion): qué cuenta como «la base no se pudo alcanzar» y qué no.
//   - services/alertasService.js: la alerta sin cron confirma la falla antes de avisar, comprueba una sola vez
//     aunque fallen muchas peticiones, respeta la espera de 30 minutos y no duplica la alerta del cron.
// La base y Telegram se simulan: ninguna prueba se conecta ni sale a internet.
const db = require('../../db');
const Alertas = require('../../services/alertasService');
const { codigoAleatorio, huellaHex } = require('../../utils/secretos');
const { esFallaDeConexion } = require('../../utils/errores');

const ENTORNO = { TELEGRAM_BOT_TOKEN: '123456:token-de-prueba', TELEGRAM_CHAT_ID_ALERTAS: '424242' };
const respuestaOk = () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: {} }) });
const caida = () => Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' });

let espiaFetch; let espiaError;
beforeEach(() => {
  Object.assign(process.env, ENTORNO);
  Alertas._reiniciar();
  espiaFetch = jest.spyOn(global, 'fetch').mockImplementation(async () => respuestaOk());
  espiaError = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  for (const v of Object.keys(ENTORNO)) delete process.env[v];
  delete process.env.URL_PUBLICA; delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  jest.useRealTimers();
  jest.restoreAllMocks();
});
afterAll(() => db.pool.end());

const textosEnviados = () => espiaFetch.mock.calls.map(([, o]) => JSON.parse(o.body).text);

describe('el código del enlace del dueño', () => {
  test('32 caracteres de los que Telegram acepta en ?start= (A-Z, a-z, 0-9, _ y -), y nunca se repite', () => {
    const codigos = Array.from({ length: 200 }, () => codigoAleatorio());
    for (const c of codigos) expect(c).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(new Set(codigos).size).toBe(200);
    expect(('dueno_' + codigos[0]).length).toBeLessThanOrEqual(64);   // el límite de Telegram para el parámetro
  });

  test('en la base va su huella SHA-256 (64 hexadecimales), siempre la misma para el mismo código', () => {
    const c = codigoAleatorio();
    expect(huellaHex(c)).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaHex(c)).toBe(huellaHex(c));
    expect(huellaHex(c)).not.toContain(c);
    expect(huellaHex('a')).not.toBe(huellaHex('b'));
  });
});

describe('esFallaDeConexion: la base no se pudo alcanzar, o la consulta estuvo mal', () => {
  test.each([
    ['conexión rechazada', Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' })],
    ['AggregateError de pg (IPv4 e IPv6) sin código propio', new AggregateError([Object.assign(new Error('x'), { code: 'ECONNREFUSED' })], '')],
    ['sin respuesta', Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })],
    ['sin DNS', Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' })],
    ['conexión cortada', new Error('Connection terminated unexpectedly')],
    ['el pool no consiguió conexión a tiempo', new Error('timeout exceeded when trying to connect')],
    ['proyecto de Supabase pausado', Object.assign(new Error('Tenant or user not found'), { code: 'XX000' })],
    ['clase 08 de PostgreSQL', Object.assign(new Error('connection failure'), { code: '08006' })],
    ['el servidor se está apagando', Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' })],
    ['sin conexiones libres', Object.assign(new Error('too many connections'), { code: '53300' })],
    ['contraseña rechazada (cambió DATABASE_URL)', Object.assign(new Error('password authentication failed'), { code: '28P01' })],
  ])('sí: %s', (_caso, err) => {
    expect(esFallaDeConexion(err)).toBe(true);
  });

  test.each([
    ['un duplicado (restricción única)', Object.assign(new Error('duplicate key'), { code: '23505' })],
    ['una columna que no existe (falta una migración)', Object.assign(new Error('column does not exist'), { code: '42703' })],
    ['un dato inválido', Object.assign(new Error('invalid input syntax'), { code: '22P02' })],
    ['un error interno cualquiera', Object.assign(new Error('se rompió algo'), { code: 'XX000' })],
    ['un error de validación de la aplicación', new Error('La cantidad debe ser mayor que cero.')],
    ['nada', null],
    ['un texto', 'ECONNREFUSED'],
  ])('no: %s', (_caso, err) => {
    expect(esFallaDeConexion(err)).toBe(false);
  });
});

describe('alerta de base caída sin cron (vigilarFalla)', () => {
  test('sin el bot o sin el chat de alertas no hace nada (ni consulta la base)', () => {
    const consulta = jest.spyOn(db, 'query');
    delete process.env.TELEGRAM_CHAT_ID_ALERTAS;
    expect(Alertas.vigilarFalla()).toBeNull();
    process.env.TELEGRAM_CHAT_ID_ALERTAS = ENTORNO.TELEGRAM_CHAT_ID_ALERTAS;
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect(Alertas.vigilarFalla()).toBeNull();
    expect(consulta).not.toHaveBeenCalled();
  });

  test('confirma 2 s después: si la base sigue sin responder, alerta con la instancia (y deja una línea en el log)', async () => {
    jest.useFakeTimers();
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'andeliza-prueba.vercel.app';
    const consulta = jest.spyOn(db, 'query').mockRejectedValue(caida());
    const promesa = Alertas.vigilarFalla();
    await jest.advanceTimersByTimeAsync(Alertas.ESPERA_ANTES_DE_CONFIRMAR_MS - 1);
    expect(consulta).not.toHaveBeenCalled();           // todavía no: espera los 2 s
    await jest.advanceTimersByTimeAsync(1);
    expect(await promesa).toBe('enviada');
    expect(consulta).toHaveBeenCalledWith('SELECT 1');
    expect(textosEnviados()[0]).toContain('⚠️ ALERTA: Andeliza ERP en andeliza-prueba.vercel.app ha perdido conexión con la base de datos.');
    expect(JSON.parse(espiaFetch.mock.calls[0][1].body).chat_id).toBe('424242');
    expect(espiaError.mock.calls).toContainEqual(['[monitoreo] la base no responde (detectado en una petición):', 'ECONNREFUSED']);
  });

  test('una falla pasajera (la base volvió a responder) no alerta', async () => {
    jest.useFakeTimers();
    jest.spyOn(db, 'query').mockResolvedValue({ rows: [{ '?column?': 1 }] });
    const promesa = Alertas.vigilarFalla();
    await jest.advanceTimersByTimeAsync(Alertas.ESPERA_ANTES_DE_CONFIRMAR_MS);
    expect(await promesa).toBe('pasajera');
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('con muchas peticiones fallando a la vez, se comprueba una sola vez y llega una sola alerta', async () => {
    jest.useFakeTimers();
    const consulta = jest.spyOn(db, 'query').mockRejectedValue(caida());
    const primera = Alertas.vigilarFalla();
    expect(Alertas.vigilarFalla()).toBeNull();
    expect(Alertas.vigilarFalla()).toBeNull();
    await jest.advanceTimersByTimeAsync(Alertas.ESPERA_ANTES_DE_CONFIRMAR_MS);
    expect(await primera).toBe('enviada');
    expect(consulta).toHaveBeenCalledTimes(1);
    expect(espiaFetch).toHaveBeenCalledTimes(1);
  });

  test('después de una alerta, durante 30 minutos ni siquiera vuelve a comprobar', async () => {
    jest.useFakeTimers();
    jest.spyOn(db, 'query').mockRejectedValue(caida());
    const primera = Alertas.vigilarFalla();
    await jest.advanceTimersByTimeAsync(Alertas.ESPERA_ANTES_DE_CONFIRMAR_MS);
    expect(await primera).toBe('enviada');
    expect(Alertas.vigilarFalla()).toBeNull();
    await jest.advanceTimersByTimeAsync(Alertas.ESPERA_ENTRE_ALERTAS_MS);
    const despues = Alertas.vigilarFalla();
    await jest.advanceTimersByTimeAsync(Alertas.ESPERA_ANTES_DE_CONFIRMAR_MS);
    expect(await despues).toBe('enviada');
    expect(espiaFetch).toHaveBeenCalledTimes(2);
  });

  test('si el cron detecta la misma caída mientras su alerta sale, el otro camino no manda una segunda', async () => {
    let soltar;
    espiaFetch.mockImplementation(() => new Promise((r) => { soltar = () => r(respuestaOk()); }));
    const delCron = Alertas.alertarBaseCaida('instancia', Date.now());
    const delOtroCamino = Alertas.alertarBaseCaida('instancia', Date.now());
    soltar();
    expect(await delCron).toBe('enviada');
    expect(await delOtroCamino).toBe('en espera');
    expect(espiaFetch).toHaveBeenCalledTimes(1);
  });

  test('la instancia se nombra por URL_PUBLICA, el dominio de la petición o el de producción de Vercel, en ese orden', () => {
    expect(Alertas.nombreInstancia()).toBe('una instancia sin nombre');
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'andeliza-jcl.vercel.app';
    expect(Alertas.nombreInstancia()).toBe('andeliza-jcl.vercel.app');
    expect(Alertas.nombreInstancia('mi-host.example')).toBe('mi-host.example');
    process.env.URL_PUBLICA = 'https://erp.negocio.hn';
    expect(Alertas.nombreInstancia('mi-host.example')).toBe('erp.negocio.hn');
  });
});
