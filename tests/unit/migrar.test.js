// Herramienta de migraciones (Fase A, ADR 006): las reglas puras, sin base de datos.
// Cada prueba dice qué se rompe si falla.
const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('../../db/migrar');

// Las carpetas temporales de cada prueba se borran al terminar el archivo
const creadas = [];
afterAll(() => creadas.forEach((c) => fs.rmSync(c, { recursive: true, force: true })));

function carpeta(archivos) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'andeliza-migrar-'));
  creadas.push(raiz);
  fs.mkdirSync(path.join(raiz, 'migrations'));
  for (const [nombre, sql] of Object.entries(archivos)) {
    fs.mkdirSync(path.dirname(path.join(raiz, nombre)), { recursive: true });
    fs.writeFileSync(path.join(raiz, nombre), sql);
  }
  return raiz;
}

describe('checksum', () => {
  // Si falla: la misma migración mide distinto en Windows (CRLF) y en Linux (LF), y la herramienta la daría
  // por «alterada» en una base aplicada desde otra máquina.
  test('ignora el fin de línea CRLF y el BOM', () => {
    expect(M.checksum('﻿SELECT 1;\r\nSELECT 2;\r\n')).toBe(M.checksum('SELECT 1;\nSELECT 2;\n'));
  });
  // Si falla: un cambio real en una migración aplicada pasaría desapercibido.
  test('cambia con cualquier cambio del contenido', () => {
    expect(M.checksum('SELECT 1;')).not.toBe(M.checksum('SELECT 2;'));
  });
});

describe('leerPlan', () => {
  // Si falla: la migración 10 se aplicaría antes que la 2 (orden de texto) o la 100 antes que la 99.
  test('ordena las migraciones por número, no por texto', () => {
    const raiz = carpeta({ 'migrations/10_b.sql': 'SELECT 10;', 'migrations/2_a.sql': 'SELECT 2;', 'migrations/100_c.sql': 'SELECT 100;', 'migrations/99_d.sql': 'SELECT 99;' });
    expect(M.leerPlan(raiz).versionadas.map((v) => v.numero)).toEqual([2, 10, 99, 100]);
  });
  // Si falla: dos migraciones con el mismo número se aplicarían en un orden que depende del sistema operativo.
  test('rechaza dos migraciones con el mismo número', () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'SELECT 1;', 'migrations/1_b.sql': 'SELECT 1;' });
    expect(() => M.leerPlan(raiz)).toThrow(/mismo número|número 1/);
  });
  // Si falla: una migración nueva con COMMIT propio cerraría la transacción de la herramienta y su registro
  // quedaría fuera de ella (un fallo a mitad dejaría la base a medias).
  test('desde la 12, rechaza BEGIN o COMMIT propios; 01 a 11 los pueden traer', () => {
    expect(() => M.leerPlan(carpeta({ 'migrations/11_vieja.sql': 'BEGIN;\nSELECT 1;\nCOMMIT;\n' }))).not.toThrow();
    expect(() => M.leerPlan(carpeta({ 'migrations/12_nueva.sql': 'BEGIN;\nSELECT 1;\nCOMMIT;\n' }))).toThrow(/BEGIN o COMMIT/);
    expect(() => M.leerPlan(carpeta({ 'migrations/01_a.sql': 'SELECT 1;', 'seguridad.sql': 'BEGIN;\nSELECT 1;\nCOMMIT;\n' }))).toThrow(/repetible/);
  });
  // Si falla: el BEGIN de un bloque PL/pgSQL (sin punto y coma) se tomaría por una transacción.
  test('el BEGIN de una función PL/pgSQL no cuenta como transacción', () => {
    expect(M.traeTransaccionPropia('CREATE FUNCTION f() RETURNS INT LANGUAGE plpgsql AS $$\nBEGIN\n  RETURN 1;\nEND;\n$$;')).toBe(false);
    expect(M.traeTransaccionPropia('begin transaction;')).toBe(true);
  });
  // Si falla: seguridad.sql se aplicaría antes que una función nueva y esa función quedaría ejecutable por PUBLIC.
  test('los repetibles van en orden de archivo y seguridad.sql al final', () => {
    const raiz = carpeta({ 'migrations/01_a.sql': 'SELECT 1;', 'funciones/20_b.sql': 'SELECT 2;', 'funciones/10_a.sql': 'SELECT 1;', 'seguridad.sql': 'SELECT 3;' });
    const r = M.leerPlan(raiz).repetibles;
    expect(r.map((x) => x.archivo)).toEqual(['funciones/10_a.sql', 'funciones/20_b.sql', 'seguridad.sql']);
    expect(r.map((x) => x.siempreAlFinal)).toEqual([false, false, true]);
  });
  // Si falla: la línea base no podría comprobar que la base de verdad tiene las tablas de las migraciones.
  test('reconoce las tablas que crea una migración', () => {
    expect(M.tablasQueCrea('CREATE TABLE a (x INT);\ncreate table if not exists public.b(\n y INT);\nCREATE TABLE "c" (z INT);').sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('conexión y confirmación', () => {
  // Si falla: la herramienta correría detrás del pooler en modo transacción, donde su candado no protege
  // contra dos corridas a la vez.
  test('rechaza el pooler en modo transacción', () => {
    expect(() => M.validarUrl('postgresql://u:p@aws-0.pooler.supabase.com:6543/postgres')).toThrow(/6543/);
    expect(() => M.validarUrl('postgresql://u:p@host:5432/postgres?pgbouncer=true')).toThrow(/modo transacción/);
    expect(() => M.validarUrl('postgresql://u:p@db.x.supabase.co:5432/postgres')).not.toThrow();
  });
  // Si falla: con la DATABASE_URL de Vercel (pooler en modo transacción) no habría forma de migrar sin copiar
  // a mano otra cadena con la contraseña.
  test('--sesion pasa del pooler en modo transacción al modo sesión del mismo host', () => {
    const s = new URL(M.urlDeSesion('postgresql://u.ref:clave@aws-0-us-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true'));
    expect([s.hostname, s.port, s.search, s.username, s.password]).toEqual(['aws-0-us-east-1.pooler.supabase.com', '5432', '', 'u.ref', 'clave']);
    expect(() => M.validarUrl(s.toString())).not.toThrow();
    expect(M.leerArgumentos(['--sesion', '--aplicar']).sesion).toBe(true);
  });

  // Si falla: un .env confundido migraría una base de producción sin que nadie lo confirmara.
  test('una base que no es de pruebas exige --confirmar con el nombre exacto del negocio', () => {
    expect(() => M.exigirConfirmacion({ base: 'postgres', nombre: 'Las Flores' })).toThrow(/--confirmar "Las Flores"/);
    expect(() => M.exigirConfirmacion({ base: 'postgres', nombre: 'Las Flores', confirmar: 'JCL Sport' })).toThrow(/No se tocó nada/);
    expect(() => M.exigirConfirmacion({ base: 'postgres', nombre: 'Las Flores', confirmar: 'Las Flores' })).not.toThrow();
    expect(() => M.exigirConfirmacion({ base: 'andeliza_test', nombre: 'Prueba' })).not.toThrow();
  });
  // Si falla: un error de tipeo en la línea de comandos aplicaría en vez de solo mostrar el estado.
  test('sin opciones, la línea de comandos solo muestra el estado', () => {
    expect(M.leerArgumentos([]).modo).toBe('estado');
    expect(M.leerArgumentos(['--aplicar', '--confirmar', 'X'])).toMatchObject({ modo: 'aplicar', confirmar: 'X' });
    expect(() => M.leerArgumentos(['--aplicarr'])).toThrow(/desconocida/);
  });
});
