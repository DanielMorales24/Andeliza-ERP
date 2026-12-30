// /salud y /api/cron/salud avisan si a la base le falta una migración que el código necesita (Fase A, ADR 006).
// Así, si alguien publica el código antes de migrar la base, el monitoreo lo dice en vez de que una pantalla
// falle más tarde. Con la base al día, las respuestas no cambian. Cada prueba dice qué se rompe si falla.
process.env.CRON_SECRET = 'secreto-de-prueba-del-esquema';
const B = require('../soporte/base');
const H = require('../soporte/http');

const salud = () => H.request(H.app).get('/salud');
const cron = () => H.request(H.app).get('/api/cron/salud').set('Authorization', 'Bearer ' + process.env.CRON_SECRET);
const ARCHIVO_12 = 'migrations/12_fase_a_parametros.sql';
const ARCHIVO_FUNCIONES = 'funciones/05_parametros.sql';

let respaldo;
beforeAll(async () => {
  await B.prepararBase();
  respaldo = await B.consulta('SELECT * FROM migraciones_aplicadas ORDER BY id');
});
afterEach(async () => {
  // Cada prueba deja el registro como estaba
  await B.consulta('ALTER TABLE IF EXISTS migraciones_aplicadas_aparte RENAME TO migraciones_aplicadas');
  await B.consulta('DELETE FROM migraciones_aplicadas');
  for (const f of respaldo) {
    await B.consulta(
      'INSERT INTO migraciones_aplicadas (id, archivo, tipo, checksum, modo, aplicada_en, aplicada_por, duracion_ms) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [f.id, f.archivo, f.tipo, f.checksum, f.modo, f.aplicada_en, f.aplicada_por, f.duracion_ms]
    );
  }
});
afterAll(async () => {
  delete process.env.CRON_SECRET;
  await B.cerrar();
  await H.cerrarApp();
});

// Si falla: el monitoreo daría por caída una instancia sana, o cambiaría la respuesta que ya conocen el
// workflow y quien comprueba un despliegue a mano.
test('con la base al día, /salud y el cron responden igual que antes', async () => {
  expect((await salud()).body).toEqual({ ok: true, base_de_datos: 'conectada' });
  const r = await cron();
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ ok: true });
});

// Si falla: se publica código que necesita la migración 12 en una base que no la tiene, y nadie se entera
// hasta que Configuración falla.
test('si falta una migración, /salud responde 500 y el cron 503, sin nombres de archivos', async () => {
  await B.consulta('DELETE FROM migraciones_aplicadas WHERE archivo = $1', [ARCHIVO_12]);
  const s = await salud();
  expect(s.status).toBe(500);
  expect(s.body).toEqual({ ok: false, base_de_datos: 'conectada', esquema: 'desfasado: faltan migraciones' });
  const c = await cron();
  expect(c.status).toBe(503);
  expect(c.body).toEqual({ ok: false, base_de_datos: 'conectada', esquema: 'desfasado: faltan migraciones', pendientes: 1 });
  expect(JSON.stringify(c.body)).not.toMatch(/\.sql/);
});

// Si falla: una función corregida en el código no llegó a la base (no se corrió la herramienta) y el
// monitoreo no lo nota.
test('si un repetible nunca se aplicó en esta versión, también es desfase', async () => {
  await B.consulta('DELETE FROM migraciones_aplicadas WHERE archivo = $1', [ARCHIVO_FUNCIONES]);
  expect((await cron()).body).toMatchObject({ esquema: 'desfasado: faltan migraciones', pendientes: 1 });
});

// Si falla: entre migrar la base y publicar el código (el orden correcto) el monitoreo daría una falsa alarma.
test('una base adelantada al código no es desfase', async () => {
  await B.consulta("INSERT INTO migraciones_aplicadas (archivo, tipo, checksum) VALUES ('migrations/99_de_otra_version.sql', 'versionada', repeat('a', 64))");
  await B.consulta("INSERT INTO migraciones_aplicadas (archivo, tipo, checksum) VALUES ($1, 'repetible', repeat('b', 64))", [ARCHIVO_FUNCIONES]);
  expect((await salud()).status).toBe(200);
  expect((await cron()).status).toBe(200);
});

// Si falla: una base que todavía no usa la herramienta (sin línea base) parecería al día.
test('una base sin registro de migraciones se informa', async () => {
  await B.consulta('ALTER TABLE migraciones_aplicadas RENAME TO migraciones_aplicadas_aparte');
  const s = await salud();
  expect(s.status).toBe(500);
  expect(s.body.esquema).toBe('sin registro de migraciones');
  expect((await cron()).status).toBe(503);
});
