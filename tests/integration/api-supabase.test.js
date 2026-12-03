// Foco: CONFIGURACIÓN INSEGURA (Semana 8). Supabase publica el esquema public por su Data API con los roles
// anon y authenticated. db/seguridad.sql la cierra: RLS en todas las tablas, vistas con security_invoker,
// sin permisos para esos roles y funciones que solo ejecuta su dueño. Aquí se imitan esos roles en la base
// de pruebas, con los permisos que Supabase les da por defecto, y se comprueba que no obtienen nada.
const B = require('../soporte/base');

// Roles con nombre propio de las pruebas (los roles son de todo el servidor, no de una base)
const ANON = 'andeliza_prueba_anon';

beforeAll(async () => {
  await B.prepararBase();   // incluye db/seguridad.sql, igual que una instancia real
  await B.consulta(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ANON}') THEN EXECUTE 'DROP OWNED BY ${ANON}'; EXECUTE 'DROP ROLE ${ANON}'; END IF;
  END $$`);
  await B.consulta(`CREATE ROLE ${ANON} NOLOGIN`);
  // Lo que Supabase le da al rol anon en public, ANTES de que se ejecute seguridad.sql
  await B.consulta(`GRANT USAGE ON SCHEMA public TO ${ANON}`);
  await B.consulta(`GRANT ALL ON ALL TABLES IN SCHEMA public TO ${ANON}`);
  await B.consulta(`GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO ${ANON}`);
  await B.consulta("SELECT registrar_auditoria(NULL, 'prueba', 'auditoria', NULL, 'Fila para comprobar que la API no la ve')");
});

afterAll(async () => {
  await B.consulta(`DROP OWNED BY ${ANON}`);
  await B.consulta(`DROP ROLE ${ANON}`);
  await B.cerrar();
});

// Corre una consulta como el rol de la API y deshace todo al terminar
async function comoAnon(sql) {
  await B.consulta('BEGIN');
  try {
    await B.consulta(`SET LOCAL ROLE ${ANON}`);
    return await B.consulta(sql);
  } finally {
    await B.consulta('ROLLBACK');
  }
}

test('todas las tablas tienen la seguridad por filas activa', async () => {
  const sinRls = await B.consulta("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity");
  expect(sinRls).toEqual([]);
  expect(await B.valor("SELECT COUNT(*)::int FROM pg_tables WHERE schemaname = 'public'")).toBeGreaterThanOrEqual(20);
});

test('aunque tenga permiso sobre las tablas, el rol de la API no lee ni una fila', async () => {
  for (const tabla of ['usuarios', 'roles_permisos', 'clientes', 'productos', 'auditoria', 'configuracion_negocio', 'partidas']) {
    expect([tabla, (await B.valor(`SELECT COUNT(*)::int FROM ${tabla}`)) > 0]).toEqual([tabla, true]);   // hay datos
    expect([tabla, await comoAnon(`SELECT * FROM ${tabla}`)]).toEqual([tabla, []]);                      // pero no los ve
  }
});

test('las vistas de cartera no sirven de atajo: se consultan con los permisos de quien pregunta', async () => {
  const opciones = await B.consulta("SELECT relname, reloptions FROM pg_class WHERE relname IN ('v_cxc', 'v_cxp') ORDER BY relname");
  expect(opciones.map((v) => v.reloptions)).toEqual([['security_invoker=true'], ['security_invoker=true']]);
  await B.consulta(`GRANT SELECT ON v_cxc, v_cxp TO ${ANON}`);
  // Con security_invoker la vista corre con los permisos del rol de la API: ni siquiera puede usar sus funciones
  await expect(comoAnon('SELECT * FROM v_cxc')).rejects.toThrow(/permission denied/);
  await expect(comoAnon('SELECT * FROM v_cxp')).rejects.toThrow(/permission denied/);
});

test('el rol de la API no puede escribir: ni crear un usuario ni borrar la auditoría', async () => {
  await expect(comoAnon("INSERT INTO usuarios (nombre, usuario, contrasena) VALUES ('Intruso', 'intruso', 'x')"))
    .rejects.toThrow(/row-level security/);
  expect(await comoAnon('DELETE FROM auditoria RETURNING id')).toEqual([]);
});

test('las funciones del sistema ya no se ejecutan por PUBLIC: crear_usuario por la API se rechaza', async () => {
  await expect(comoAnon("SELECT crear_usuario('Intruso', 'intruso', 'Intruso.2026', 1, FALSE, 1)"))
    .rejects.toThrow(/permission denied for function crear_usuario/);
  const abiertas = await B.consulta(`
    SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND has_function_privilege('public', p.oid, 'EXECUTE')
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`);
  expect(abiertas).toEqual([]);
});

test('seguridad.sql se puede repetir sin errores', async () => {
  const fs = require('fs');
  const path = require('path');
  await B.consulta(fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'seguridad.sql'), 'utf8'));
  expect(await B.consulta("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity")).toEqual([]);
});
