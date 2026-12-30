// Parámetros legales y del negocio con historial (Fase A, ADR 007).
// Primero las reglas en la base (registrar_parametro, anular_parametro, la restricción de exclusión y el
// trigger de inmutabilidad), después la pantalla y sus permisos, y al final el primer consumidor: la tasa de
// impuesto de Configuración solo acepta tasas vigentes. Cada prueba dice qué se rompe si falla.
const B = require('../soporte/base');
const H = require('../soporte/http');

let admin;
let contador;
let vendedor;
let supervisor;
let adminId;

// Una definición de juguete para no depender de las tasas reales en las pruebas de vigencia
const CLAVE = 'pruebas.tasa_de_prueba';
const registrar = (valor, desde, fuente = 'Acuerdo de prueba 1-2026', usuario = null) =>
  B.valor('SELECT registrar_parametro($1, $2::jsonb, $3::date, $4, NULL, $5)', [CLAVE, JSON.stringify(valor), desde, fuente, usuario]);
const vigenteEn = (fecha) => B.valor('SELECT parametro_numero($1, $2::date)', [CLAVE, fecha]).then(Number);
const filas = () => B.consulta('SELECT id, valor, vigente_desde::text AS desde, vigente_hasta::text AS hasta, anulado FROM parametros WHERE clave = $1 ORDER BY vigente_desde, id', [CLAVE]);

beforeAll(async () => {
  await B.prepararBase();
  [admin, contador, vendedor, supervisor] = [await H.entrar('admin'), await H.entrar('contador'), await H.entrar('vendedor'), await H.entrar('supervisor')];
  adminId = await B.idUsuario('admin');
});
beforeEach(async () => {
  // Cada prueba de vigencias empieza con la definición de juguete limpia (TRUNCATE no pasa por el trigger de filas)
  await B.consulta("DELETE FROM parametros_definicion WHERE clave = $1 AND NOT EXISTS (SELECT 1 FROM parametros WHERE clave = $1)", [CLAVE]);
  await B.consulta('ALTER TABLE parametros DISABLE TRIGGER trg_parametros_inmutables');
  await B.consulta('DELETE FROM parametros WHERE clave = $1', [CLAVE]);
  await B.consulta('ALTER TABLE parametros ENABLE TRIGGER trg_parametros_inmutables');
  await B.consulta(
    `INSERT INTO parametros_definicion (clave, nombre, modulo, ambito, tipo_valor, valor_minimo, valor_maximo)
     VALUES ($1, 'Tasa de prueba', 'pruebas', 'legal', 'porcentaje', 0, 1) ON CONFLICT (clave) DO NOTHING`, [CLAVE]
  );
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

describe('vigencias en la base', () => {
  // Si falla: un documento de marzo tomaría la tasa de enero, o la de diciembre, según cuándo se consulte.
  test('un valor nuevo cierra el anterior el día antes, y cada fecha devuelve el valor que regía', async () => {
    await registrar(0.12, '2010-01-01');
    await registrar(0.15, '2014-01-01');
    expect(await filas()).toEqual([
      expect.objectContaining({ desde: '2010-01-01', hasta: '2013-12-31' }),
      expect.objectContaining({ desde: '2014-01-01', hasta: null }),
    ]);
    expect(await vigenteEn('2013-12-31')).toBe(0.12);
    expect(await vigenteEn('2014-01-01')).toBe(0.15);
    expect(await vigenteEn('2030-06-30')).toBe(0.15);
  });

  // Si falla: un cambio retroactivo (como el salario mínimo, que se publica en abril y rige desde enero)
  // dejaría huecos o dos valores el mismo día.
  test('un valor en medio de un período cerrado dura hasta el siguiente cambio', async () => {
    await registrar(0.10, '2020-01-01');
    await registrar(0.20, '2022-01-01');
    await registrar(0.15, '2021-01-01');
    expect((await filas()).map((f) => [f.desde, f.hasta])).toEqual([
      ['2020-01-01', '2020-12-31'], ['2021-01-01', '2021-12-31'], ['2022-01-01', null],
    ]);
  });

  // Si falla: dos valores vigentes a la vez y cada consulta devolvería uno distinto.
  test('la base impide dos valores vigentes a la vez para la misma clave, aunque se inserten a mano', async () => {
    await registrar(0.15, '2014-01-01');
    await expect(B.consulta(
      "INSERT INTO parametros (clave, valor, fuente, vigente_desde) VALUES ($1, '0.18', 'x', '2020-01-01')", [CLAVE]
    )).rejects.toThrow(/exc_parametros_traslape/);
  });

  // Si falla: alguien cambia una tasa vieja y los reportes de años anteriores cambian sin dejar rastro.
  test('un valor registrado no se edita ni se borra', async () => {
    const id = await registrar(0.15, '2014-01-01');
    await expect(B.consulta("UPDATE parametros SET valor = '0.16' WHERE id = $1", [id])).rejects.toThrow(/no se edita/);
    await expect(B.consulta('UPDATE parametros SET vigente_hasta = NULL WHERE id = $1', [id])).rejects.toThrow(/no se edita/);
    await expect(B.consulta('DELETE FROM parametros WHERE id = $1', [id])).rejects.toThrow(/no se borra/);
  });

  // Si falla: una tasa legal sin decreto ni acuerdo que la respalde; nadie podría auditar de dónde salió.
  test('un parámetro legal exige su fuente', async () => {
    await expect(registrar(0.15, '2014-01-01', '')).rejects.toThrow(/necesita su fuente/);
    await expect(registrar(0.15, '2014-01-01', '   ')).rejects.toThrow(/necesita su fuente/);
  });

  // Si falla: se guardaría 15 (1500 %) en vez de 0.15, o un texto donde va un número.
  test('valida el tipo y el rango del valor', async () => {
    await expect(registrar(15, '2014-01-01')).rejects.toThrow(/no puede ser mayor que 1/);
    await expect(registrar('quince', '2014-01-01')).rejects.toThrow(/debe ser un número/);
    await expect(registrar(-0.1, '2014-01-01')).rejects.toThrow(/no puede ser menor que 0/);
  });

  // Si falla: un valor mal tipeado no se podría corregir sin editar la tabla a mano.
  test('anular un valor registrado por error devuelve la vigencia al anterior, y queda en la auditoría', async () => {
    await registrar(0.15, '2014-01-01');
    const errado = await registrar(0.51, '2026-01-01', 'Acuerdo de prueba 2-2026', adminId);
    expect(await vigenteEn('2026-06-01')).toBe(0.51);
    await B.consulta('SELECT anular_parametro($1, $2, $3)', [errado, 'Se escribió 51 en vez de 15', adminId]);
    expect(await vigenteEn('2026-06-01')).toBe(0.15);
    expect((await filas()).map((f) => [f.desde, f.hasta, f.anulado])).toEqual([['2014-01-01', null, false], ['2026-01-01', null, true]]);
    expect(await B.valor("SELECT COUNT(*)::int FROM auditoria WHERE accion IN ('registrar_parametro', 'anular_parametro') AND entidad_id = $1", [errado])).toBe(2);
    // Y ya se puede registrar el valor correcto en esa fecha
    await registrar(0.15, '2026-01-01');
  });

  // Si falla: se podrían cargar dos valores para el mismo día (uno taparía al otro sin aviso).
  test('no acepta otro valor que empiece el mismo día que uno vigente', async () => {
    await registrar(0.15, '2014-01-01');
    await expect(registrar(0.16, '2014-01-01')).rejects.toThrow(/Ya hay un valor .* que empieza el 01\/01\/2014/);
  });

  // Si falla: un documento se calcularía con un valor vacío (o cero) en lugar de detenerse.
  test('sin valor vigente en la fecha, avisa qué falta', async () => {
    await registrar(0.15, '2014-01-01');
    await expect(vigenteEn('2013-06-01')).rejects.toThrow(/No hay un valor vigente de «Tasa de prueba» para el 01\/06\/2013/);
  });
});

describe('las tasas del ISV', () => {
  // Si falla: una instancia nueva arranca sin tasas de impuesto, o con tasas sin fuente.
  test('vienen sembradas con su fuente: 15 % general y 18 % especial, desde 2014', async () => {
    const isv = await B.consulta(
      "SELECT clave, (valor #>> '{}')::numeric AS tasa, vigente_desde::text AS desde, fuente FROM parametros WHERE clave LIKE 'impuestos.isv%' AND NOT anulado ORDER BY clave"
    );
    expect(isv.map((r) => [r.clave, Number(r.tasa), r.desde])).toEqual([
      ['impuestos.isv_especial', 0.18, '2014-01-01'], ['impuestos.isv_general', 0.15, '2014-01-01'],
    ]);
    isv.forEach((r) => expect(r.fuente.length).toBeGreaterThan(20));
  });
});

describe('la pantalla y sus permisos', () => {
  // Si falla: el historial no se ve, o quien no debe ve o cambia las tasas.
  test('el administrador y el contador ven el historial; el vendedor y el supervisor no', async () => {
    for (const agente of [admin, contador]) {
      const r = await agente.get('/configuracion/parametros');
      expect(r.status).toBe(200);
      expect(r.text).toMatch(/ISV: tasa general/);
      expect(r.text).toMatch(/Decreto 278-2013/);
    }
    for (const agente of [vendedor, supervisor]) expect((await agente.get('/configuracion/parametros')).status).toBe(403);
  });

  // Si falla: el contador, que lleva los impuestos, no podría actualizar una tasa sin pedirle la cuenta al administrador.
  test('el contador registra un valor nuevo desde la pantalla, escrito en porcentaje', async () => {
    const r = await H.json.post(contador, '/configuracion/parametros', { clave: CLAVE, valor: '15', vigente_desde: '2014-01-01', fuente: 'Acuerdo de prueba 3-2026' });
    expect(r.status).toBe(200);
    expect(await vigenteEn('2020-01-01')).toBe(0.15);
    const p = r.body.parametros.find((x) => x.clave === CLAVE);
    expect(p.vigente.valorTexto).toBe('15 %');
    expect(p.vigente.registradoPor).toBe('Contador de Pruebas');
  });

  // Si falla: un valor registrado para el año que viene aparecería como «Histórico» (encontrado en el ensayo
  // de la Fase A).
  test('un valor que todavía no rige se muestra como programado', async () => {
    await registrar(0.15, '2014-01-01');
    await registrar(0.16, '2999-01-01');
    const p = (await H.json.get(admin, '/configuracion/parametros/datos')).body.parametros.find((x) => x.clave === CLAVE);
    expect(p.historial.map((h) => [h.valorTexto, h.vigente, h.programado])).toEqual([['16 %', false, true], ['15 %', true, false]]);
  });

  // Si falla: el vendedor cambiaría una tasa llamando a la ruta sin pasar por la pantalla.
  test('el vendedor no puede registrar ni anular', async () => {
    const r = await H.json.post(vendedor, '/configuracion/parametros', { clave: CLAVE, valor: '15', vigente_desde: '2014-01-01', fuente: 'x' });
    expect(r.status).toBe(403);
    const id = await registrar(0.15, '2014-01-01');
    expect((await H.json.post(vendedor, `/configuracion/parametros/${id}/anular`, { motivo: 'Intento del vendedor' })).status).toBe(403);
    expect(await filas()).toHaveLength(1);
  });

  // Si falla: el error de la base no llega a la persona y no sabe por qué no se guardó.
  test('los errores de la base llegan como mensaje claro', async () => {
    const r = await H.json.post(admin, '/configuracion/parametros', { clave: CLAVE, valor: '15', vigente_desde: '2014-01-01', fuente: '' });
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/necesita su fuente/);
  });

  // Si falla: el contador entra al menú y cae en una página de «Sin permiso».
  test('quien solo tiene los parámetros entra desde el menú directo a esa pestaña', async () => {
    const r = await contador.get('/finanzas');
    expect(r.text).toMatch(/href="\/configuracion\/parametros"/);
  });
});

describe('el primer consumidor: la tasa de impuesto de Configuración', () => {
  // Si falla: se podría elegir una tasa que no es ley en Honduras (antes se aceptaban 12, 13 y 16 %).
  test('el formato regional solo acepta las tasas vigentes', async () => {
    const base = { moneda: 'L', formatoFecha: 'DD/MM/YYYY', zonaHoraria: 'America/Tegucigalpa' };
    expect((await H.json.put(admin, '/configuracion/regional', { ...base, tasaImpuesto: 12 })).status).toBe(422);
    expect((await H.json.put(admin, '/configuracion/regional', { ...base, tasaImpuesto: 18 })).status).toBe(200);
    expect((await H.json.put(admin, '/configuracion/regional', { ...base, tasaImpuesto: 0 })).status).toBe(200);
    expect((await H.json.put(admin, '/configuracion/regional', { ...base, tasaImpuesto: 15 })).status).toBe(200);
  });

  // Si falla: el CAI se activaría con una tasa escrita a mano (antes, cualquier número de 0 a 100).
  test('el CAI solo se activa con una tasa vigente', async () => {
    const cai = { sar: true, cai: 'AAAAAA-BBBBBB-CCCCCC-DDDDDD-EEEEEE-FF', rango_inicio: 1, rango_fin: 100, fecha_limite: '2099-12-31' };
    const mal = await H.json.put(admin, '/configuracion/facturacion', { ...cai, tasa: '13' });
    expect(mal.status).toBe(422);
    expect(mal.body.error).toMatch(/vigentes/);
    expect((await H.json.put(admin, '/configuracion/facturacion', { ...cai, tasa: '15' })).status).toBe(200);
    await H.json.put(admin, '/configuracion/facturacion', { sar: false });
  });

  // Si falla: una tasa nueva del ISV (otra fila de parámetros) no aparecería en Configuración sin tocar el código.
  test('la lista de tasas sale de los parámetros vigentes', async () => {
    const datosDe = async (ruta) => JSON.parse(/<script type="application\/json" id="datos-pagina">([\s\S]*?)<\/script>/.exec((await admin.get(ruta)).text)[1]);
    expect((await datosDe('/configuracion')).maestro.tasasImpuesto.map((t) => t.valor)).toEqual([0, 15, 18]);
    expect((await datosDe('/configuracion/facturacion')).tasasImpuesto.map((t) => t.valor)).toEqual([0, 15, 18]);
  });
});
