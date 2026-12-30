// Facturación fiscal (CAI). Fase A: el vencimiento del CAI se cuenta con la fecha de Honduras (hoy_negocio),
// no con la de la sesión de PostgreSQL. En Supabase la sesión está en UTC: desde las 6 p. m. de Honduras,
// CURRENT_DATE ya es mañana. La numeración de 16 dígitos (Fase B1) tiene su archivo: numeracion-sar.test.js.
//
// Para que la prueba no dependa de la hora en que corre, la sesión de la base se pone en una zona donde la
// fecha SIEMPRE difiere de la de Honduras en este momento:
//   - desde las 4 a. m. de Honduras, UTC+14 (20 horas adelante): la sesión ya está en mañana;
//   - antes de las 4 a. m., UTC−12 (6 horas atrás): la sesión sigue en ayer.
// PGOPTIONS lo leen tanto la conexión de las pruebas como el pool de la aplicación (db.js), así que tiene
// que fijarse antes de cargarlos.
const horaHonduras = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Tegucigalpa', hour: '2-digit', hour12: false }).format(new Date())) % 24;
const SESION_ADELANTADA = horaHonduras >= 4;
process.env.PGOPTIONS = `-c TimeZone=${SESION_ADELANTADA ? 'Etc/GMT-14' : 'Etc/GMT+12'}`;

const B = require('../soporte/base');
const db = require('../../db');
const Fiscal = require('../../models/fiscal');

async function caiQueVence(expresionFecha) {
  // Fuera de las reglas (que no dejan activar un CAI vencido): el que vence con el tiempo ya estaba activo
  await B.consulta(`SET session_replication_role = replica; DELETE FROM configuracion_fiscal;
    INSERT INTO configuracion_fiscal (cai, punto_emision_id, rango_inicio, rango_fin, primer_numero, numero_actual, fecha_limite)
    SELECT 'CAI-DE-PRUEBA-FICTICIO', punto_emision_id, 1, 100, 1, 0, ${expresionFecha} FROM configuracion_negocio;
    SET session_replication_role = origin;`);
}
const siguienteNumero = () => B.valor("SELECT numero FROM obtener_siguiente_numero_fiscal((SELECT punto_emision_id FROM configuracion_negocio), '01')");

beforeAll(async () => {
  await B.prepararBase();
});
afterAll(async () => {
  delete process.env.PGOPTIONS;
  await B.cerrar();
  await db.pool.end();
});

describe('vencimiento del CAI', () => {
  // Precondición: si la fecha de la sesión no difiriera de la de Honduras, las pruebas de abajo no probarían nada
  test('la sesión de la base está en otra fecha que Honduras', async () => {
    expect(await B.valor('SELECT CURRENT_DATE <> hoy_negocio()')).toBe(true);
    expect(await B.valor(`SELECT CURRENT_DATE ${SESION_ADELANTADA ? '>' : '<'} hoy_negocio()`)).toBe(true);
  });

  // Si falla: un CAI que vence hoy se bloquea desde las 6 p. m. (sesión en UTC), o un CAI vencido ayer en
  // Honduras sigue emitiendo facturas hasta la medianoche UTC. Las dos son facturas fuera de la autorización del SAR.
  test('un CAI vence según la fecha de Honduras, no la de la sesión', async () => {
    if (SESION_ADELANTADA) {
      await caiQueVence('hoy_negocio()');                               // vence hoy en Honduras: todavía sirve
      expect(await siguienteNumero()).toBe('000-001-01-00000001');
    } else {
      await caiQueVence('hoy_negocio() - 1');                           // venció ayer en Honduras
      await expect(siguienteNumero()).rejects.toThrow(/ya venció/);
    }
  });

  // Si falla: Configuración avisa con un día de diferencia cuántos días le quedan al CAI.
  test('los días que le quedan al CAI se cuentan con la fecha de Honduras', async () => {
    await caiQueVence('hoy_negocio() + 10');
    const modo = await Fiscal.modoFacturacion();
    expect(modo.modo).toBe('sar');
    expect(Number(modo.dias)).toBe(10);
  });
});
