// Herramienta de migraciones (Fase A, ADR 006) contra la base de pruebas real.
// Cada prueba arma una carpeta temporal con migraciones de juguete, deja el esquema public vacío y aplica.
// Al final, la última prueba aplica el árbol real del repositorio dos veces. Cada prueba dice qué se rompe si falla.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Client } = require('pg');
const M = require('../../db/migrar');
const B = require('../soporte/base');

let cliente;
const q = async (sql, params) => (await cliente.query(sql, params)).rows;
const existe = async (tabla) => (await q('SELECT to_regclass($1) IS NOT NULL AS hay', [`public.${tabla}`]))[0].hay;
const registro = () => q('SELECT archivo, tipo, modo FROM migraciones_aplicadas ORDER BY id');

// Las carpetas temporales de cada prueba se borran al terminar el archivo
const creadas = [];
afterAll(() => creadas.forEach((c) => fs.rmSync(c, { recursive: true, force: true })));

function carpeta(archivos) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'andeliza-migrar-'));
  creadas.push(raiz);
  fs.mkdirSync(path.join(raiz, 'migrations'));
  escribir(raiz, archivos);
  return raiz;
}
function escribir(raiz, archivos) {
  for (const [nombre, sql] of Object.entries(archivos)) {
    fs.mkdirSync(path.dirname(path.join(raiz, nombre)), { recursive: true });
    fs.writeFileSync(path.join(raiz, nombre), sql);
  }
}
const aplicar = (raiz, extra = {}) => M.aplicar({ cliente, raiz, autor: 'prueba', ...extra });

beforeAll(async () => {
  cliente = new Client({ connectionString: process.env.DATABASE_URL });
  await cliente.connect();
});
beforeEach(async () => {
  await q('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
});
afterAll(async () => {
  await cliente.end();
  await B.cerrar();
});

describe('aplicar', () => {
  // Si falla: una base nueva no queda igual que las demás, o la herramienta no sabe qué aplicó.
  test('aplica en orden numérico y registra cada archivo con su checksum', async () => {
    const raiz = carpeta({
      'migrations/10_c.sql': 'CREATE TABLE c (id INT REFERENCES b(id));',
      'migrations/2_b.sql': 'CREATE TABLE b (id INT PRIMARY KEY REFERENCES a(id));',
      'migrations/1_a.sql': 'CREATE TABLE a (id INT PRIMARY KEY);',
    });
    const r = await aplicar(raiz);
    expect(r.versionadas).toEqual(['migrations/1_a.sql', 'migrations/2_b.sql', 'migrations/10_c.sql']);
    const filas = await q('SELECT archivo, checksum FROM migraciones_aplicadas ORDER BY id');
    expect(filas.map((f) => f.checksum)).toEqual(M.leerPlan(raiz).versionadas.map((v) => v.checksum));
  });

  // Si falla: cada despliegue volvería a correr migraciones ya aplicadas.
  test('una segunda corrida no aplica nada', async () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'CREATE TABLE a (id INT);', 'funciones/10_f.sql': 'CREATE OR REPLACE FUNCTION f() RETURNS INT LANGUAGE sql AS $$ SELECT 1 $$;' });
    await aplicar(raiz);
    const r = await aplicar(raiz);
    expect(r.versionadas).toEqual([]);
    expect(r.repetibles).toEqual([]);
  });

  // Si falla: una migración rota deja la base a medias (tablas creadas sin registro, o registro sin tablas),
  // que es justo lo que el plan de reversión de docs/operacion.md supone que no pasa.
  test('si una migración falla a mitad, no queda nada de ella; las anteriores sí y se corrige hacia adelante', async () => {
    const raiz = carpeta({
      'migrations/01_a.sql': 'CREATE TABLE a (id INT);',
      'migrations/02_b.sql': 'CREATE TABLE b (id INT);\nINSERT INTO b VALUES (1);\nSELECT 1 / 0;',
      'migrations/03_c.sql': 'CREATE TABLE c (id INT);',
    });
    await expect(aplicar(raiz)).rejects.toThrow(/02_b\.sql: .*division by zero|02_b\.sql: .*división/i);
    expect(await existe('a')).toBe(true);
    expect(await existe('b')).toBe(false);
    expect(await existe('c')).toBe(false);
    expect((await registro()).map((f) => f.archivo)).toEqual(['migrations/01_a.sql']);
    // Se corrige el archivo que falló (nunca se aplicó, así que se puede editar) y se vuelve a correr
    escribir(raiz, { 'migrations/02_b.sql': 'CREATE TABLE b (id INT);' });
    const r = await aplicar(raiz);
    expect(r.versionadas).toEqual(['migrations/02_b.sql', 'migrations/03_c.sql']);
  });

  // Si falla: un archivo podría quedar aplicado sin su fila en el registro (por ejemplo, si el proceso se corta
  // entre los dos), y la próxima corrida lo volvería a aplicar encima. Reforzada en la Fase A después de que la
  // mutación M3 (quitar el BEGIN) no se detectara: la prueba anterior solo cubría un fallo DENTRO del archivo.
  test('el archivo y su registro van juntos: si el registro falla, el archivo tampoco queda', async () => {
    const raiz = carpeta({
      'migrations/01_a.sql': [
        'CREATE TABLE x (id INT);',
        "CREATE FUNCTION rechazar_registro() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'registro rechazado'; END $$;",
        'CREATE TRIGGER t_rechazar BEFORE INSERT ON migraciones_aplicadas FOR EACH ROW EXECUTE FUNCTION rechazar_registro();',
      ].join('\n'),
    });
    await expect(aplicar(raiz)).rejects.toThrow(/registro rechazado/);
    expect(await existe('x')).toBe(false);
    expect((await q("SELECT COUNT(*)::int AS n FROM pg_trigger WHERE tgname = 't_rechazar'"))[0].n).toBe(0);
  });

  // Si falla: las migraciones 01 a 11, que traen su BEGIN/COMMIT, no se podrían aplicar en una base nueva.
  test('aplica una migración heredada con BEGIN y COMMIT propios y la registra', async () => {
    const raiz = carpeta({ 'migrations/05_vieja.sql': 'BEGIN;\nCREATE TABLE v (id INT);\nCOMMIT;\n' });
    await aplicar(raiz);
    expect(await existe('v')).toBe(true);
    expect(await registro()).toEqual([{ archivo: 'migrations/05_vieja.sql', tipo: 'versionada', modo: 'aplicada' }]);
  });

  // Si falla: alguien edita una migración ya aplicada y las bases quedan distintas entre sí sin que nadie lo note.
  test('si un archivo ya aplicado cambió, se detiene antes de aplicar nada', async () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'CREATE TABLE a (id INT);' });
    await aplicar(raiz);
    escribir(raiz, { 'migrations/01_a.sql': 'CREATE TABLE a (id BIGINT);', 'migrations/02_b.sql': 'CREATE TABLE b (id INT);' });
    await expect(aplicar(raiz)).rejects.toThrow(/cambiaron en el código: migrations\/01_a\.sql/);
    expect(await existe('b')).toBe(false);
  });

  // Si falla: una migración que llegó tarde (de otra rama) se aplicaría después de otras que quizá dependan de ella.
  test('rechaza una migración pendiente con número menor que la última aplicada', async () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'SELECT 1;', 'migrations/03_c.sql': 'SELECT 3;' });
    await aplicar(raiz);
    escribir(raiz, { 'migrations/02_b.sql': 'CREATE TABLE b (id INT);' });
    await expect(aplicar(raiz)).rejects.toThrow(/anteriores a la última aplicada y no se aplicaron: migrations\/02_b\.sql/);
    expect(await existe('b')).toBe(false);
  });

  // Si falla: una función corregida en el código no llega a la base, o llega sin que seguridad.sql le quite
  // el permiso de PUBLIC.
  test('un repetible se vuelve a aplicar solo cuando cambia, y seguridad.sql se repite cada vez que algo cambió', async () => {
    const raiz = carpeta({
      'migrations/01_a.sql': 'CREATE TABLE seg (n INT);',
      'funciones/10_f.sql': 'CREATE OR REPLACE FUNCTION f() RETURNS INT LANGUAGE sql AS $$ SELECT 1 $$;',
      'seguridad.sql': 'INSERT INTO seg VALUES (1);',
    });
    await aplicar(raiz);
    expect(Number((await q('SELECT f() AS v'))[0].v)).toBe(1);
    await aplicar(raiz);                                    // nada cambió: seguridad tampoco se repite
    expect(Number((await q('SELECT COUNT(*) AS n FROM seg'))[0].n)).toBe(1);

    escribir(raiz, { 'funciones/10_f.sql': 'CREATE OR REPLACE FUNCTION f() RETURNS INT LANGUAGE sql AS $$ SELECT 2 $$;' });
    const r = await aplicar(raiz);
    expect(r.repetibles).toEqual(['funciones/10_f.sql', 'seguridad.sql']);
    expect(Number((await q('SELECT f() AS v'))[0].v)).toBe(2);
    expect(Number((await q('SELECT COUNT(*) AS n FROM seg'))[0].n)).toBe(2);

    escribir(raiz, { 'migrations/02_b.sql': 'CREATE TABLE b (id INT);' });  // solo una migración nueva
    expect((await aplicar(raiz)).repetibles).toEqual(['seguridad.sql']);
    expect((await q("SELECT COUNT(*)::int AS n FROM migraciones_aplicadas WHERE archivo = 'funciones/10_f.sql'"))[0].n).toBe(2);
  });

  // Si falla: dos personas (o dos terminales) migran la misma base a la vez y una aplica a medias sobre la otra.
  test('si otra sesión tiene el candado, sale sin tocar nada', async () => {
    const otra = new Client({ connectionString: process.env.DATABASE_URL });
    await otra.connect();
    try {
      await otra.query('SELECT pg_advisory_lock($1)', [M.CANDADO]);
      const raiz = carpeta({ 'migrations/01_a.sql': 'CREATE TABLE a (id INT);' });
      await expect(aplicar(raiz)).rejects.toThrow(/Otra migración está en curso/);
      expect(await existe('a')).toBe(false);
      expect(await existe('migraciones_aplicadas')).toBe(false);
    } finally {
      await otra.end();   // al cerrar la sesión se suelta su candado
    }
  });

  // Si falla: la tabla del registro queda expuesta por la Data API de Supabase.
  test('el registro nace con seguridad por filas', async () => {
    await aplicar(carpeta({ 'migrations/01_a.sql': 'SELECT 1;' }));
    expect((await q("SELECT relrowsecurity AS rls FROM pg_class WHERE oid = 'public.migraciones_aplicadas'::regclass"))[0].rls).toBe(true);
  });
});

describe('estado', () => {
  // Si falla: mirar el estado de una base de producción la modificaría (crearía tablas).
  test('es solo lectura: en una base sin registro no crea nada', async () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'CREATE TABLE a (id INT);' });
    const e = await M.estado({ cliente, raiz });
    expect(e.hayRegistro).toBe(false);
    expect(e.versionadas).toEqual([expect.objectContaining({ archivo: 'migrations/01_a.sql', estado: 'pendiente' })]);
    expect(await existe('migraciones_aplicadas')).toBe(false);
  });

  // Si falla: no se distingue una base adelantada (normal entre migrar y desplegar) de una atrasada.
  test('distingue una base adelantada de una atrasada en los repetibles', async () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'SELECT 1;', 'funciones/10_f.sql': 'SELECT 1;' });
    await aplicar(raiz);
    escribir(raiz, { 'funciones/10_f.sql': 'SELECT 2;' });
    await aplicar(raiz);
    escribir(raiz, { 'funciones/10_f.sql': 'SELECT 1;' });            // el código vuelve a la versión anterior
    expect((await M.estado({ cliente, raiz })).repetibles[0].estado).toBe('anterior');
    escribir(raiz, { 'funciones/10_f.sql': 'SELECT 3;' });            // el código trae una versión que la base no tiene
    expect((await M.estado({ cliente, raiz })).repetibles[0].estado).toBe('pendiente');
  });
});

describe('línea base', () => {
  // Si falla: las bases instaladas a mano (desarrollo, JCL Sport, Las Flores) no podrían empezar a usar la
  // herramienta sin volver a correr 01 a 11 encima de sus datos.
  test('registra las migraciones existentes sin ejecutarlas y después aplica solo las nuevas', async () => {
    const raiz = carpeta({
      'migrations/01_a.sql': 'CREATE TABLE a (id INT);',
      'migrations/02_b.sql': 'CREATE TABLE b (id INT);\nINSERT INTO b VALUES (99);',
      'migrations/03_c.sql': 'CREATE TABLE c (id INT);',
    });
    await q('CREATE TABLE a (id INT); CREATE TABLE b (id INT);');    // instaladas a mano, sin la fila 99
    const r = await M.lineaBase({ cliente, raiz, hasta: 2, autor: 'prueba' });
    expect(r.registradas).toEqual(['migrations/01_a.sql', 'migrations/02_b.sql']);
    expect((await registro()).map((f) => f.modo)).toEqual(['linea_base', 'linea_base']);
    expect((await q('SELECT COUNT(*)::int AS n FROM b'))[0].n).toBe(0);  // no se ejecutó
    expect((await aplicar(raiz)).versionadas).toEqual(['migrations/03_c.sql']);
  });

  // Si falla: en una base instalada a mano se intentaría la migración 01 encima de sus datos, con un error que
  // no dice qué hacer. Encontrado en el ensayo de la Fase A sobre una copia armada como desarrollo.
  test('una base con tablas y sin registro exige la línea base antes de aplicar', async () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'CREATE TABLE a (id INT);' });
    await q('CREATE TABLE a (id INT); INSERT INTO a VALUES (7);');
    await expect(aplicar(raiz)).rejects.toThrow(/ya tiene 1 tablas y no tiene registro de migraciones: .*--linea-base/);
    expect(await existe('migraciones_aplicadas')).toBe(false);
    expect((await q('SELECT COUNT(*)::int AS n FROM a'))[0].n).toBe(1);
  });

  // Si falla: se marcaría como aplicada una migración cuyas tablas la base no tiene.
  test('se niega si la base no tiene las tablas de esas migraciones', async () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'CREATE TABLE a (id INT);', 'migrations/02_b.sql': 'CREATE TABLE b (id INT);' });
    await q('CREATE TABLE a (id INT);');
    await expect(M.lineaBase({ cliente, raiz, hasta: 2 })).rejects.toThrow(/no tiene estas tablas.*b \(migrations\/02_b\.sql\)/);
    expect(await existe('migraciones_aplicadas')).toBe(false);
  });

  // Si falla: una segunda línea base taparía migraciones que de verdad faltan.
  test('solo se marca una vez', async () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'SELECT 1;' });
    await aplicar(raiz);
    await expect(M.lineaBase({ cliente, raiz, hasta: 1 })).rejects.toThrow(/solo se marca una vez/);
  });
});

describe('el árbol real del repositorio', () => {
  // Si falla: una instancia nueva no se puede instalar con la herramienta, o reaplicar sobre una base al día
  // cambia algo (no sería seguro correrla en producción).
  test('se instala desde cero y una segunda corrida no cambia nada', async () => {
    const r1 = await M.aplicar({ cliente, autor: 'prueba' });
    expect(r1.versionadas.length).toBeGreaterThanOrEqual(11);
    expect(r1.repetibles).toContain('seguridad.sql');
    const r2 = await M.aplicar({ cliente, autor: 'prueba' });
    expect(r2.versionadas).toEqual([]);
    expect(r2.repetibles).toEqual([]);
    const e = await M.estado({ cliente });
    expect(e.versionadas.every((v) => v.estado === 'aplicada')).toBe(true);
    expect(e.repetibles.every((x) => x.estado === 'al_dia')).toBe(true);
  });

  // Si falla: la primera corrida de la herramienta en una base en uso (que reaplica todas las funciones)
  // iniciaría la contabilidad sola, como hacía el bloque DO del viejo functions.sql.
  test('reaplicar todas las funciones sobre una base con datos no inicia la contabilidad', async () => {
    await B.prepararBase();
    await q('UPDATE configuracion_negocio SET contabilidad_inicio = NULL');
    expect(Number((await q('SELECT COUNT(*) AS n FROM productos'))[0].n)).toBeGreaterThan(0);
    const partidas = Number((await q('SELECT COUNT(*) AS n FROM partidas'))[0].n);
    for (const r of M.leerPlan().repetibles) await q(r.sql);
    expect((await q('SELECT contabilidad_inicio FROM configuracion_negocio'))[0].contabilidad_inicio).toBeNull();
    expect(Number((await q('SELECT COUNT(*) AS n FROM partidas'))[0].n)).toBe(partidas);
  });
});
