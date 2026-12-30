// La configuración fiscal de principio a fin (Fase B1, ADR 014): quién puede dar factura con CAI, quién solo interna,
// qué se le pide a cada negocio y qué pasa cuando falta un dato. Cada prueba dice qué se rompe si falla.
const B = require('../soporte/base');
const H = require('../soporte/http');

let admin; let vendedor; let supervisor; let gorra;
const CAI = 'ABCDEF-123456-ABCDEF-123456-ABCDEF-12';
const cobrar = (agente, cambios = {}) => H.json.post(agente, '/pos/cobrar', { items: [{ producto_id: gorra, cantidad: 1 }], metodo_pago: 'efectivo', clave: H.claveCobro(), ...cambios });
const regimen = (r) => H.json.put(admin, '/configuracion/regimen', { regimen: r, ...(r === 'registrado' ? { impuesto: 'gravado_isv_general' } : {}) });
const datosDe = async (ruta) => JSON.parse(/<script type="application\/json" id="datos-pagina">([\s\S]*?)<\/script>/.exec((await admin.get(ruta)).text)[1]);
const guia = async () => (await datosDe('/configuracion/facturacion')).guia;
const cargarCai = async () => {
  const punto = Number(await B.valor('SELECT punto_emision_id FROM configuracion_negocio'));
  return H.json.post(admin, '/configuracion/cai', { punto_emision_id: punto, cai: CAI, rango_inicio: '1', rango_fin: '500', primer_numero: '', fecha_limite: '2099-12-31' });
};
const ventas = () => B.valor('SELECT COUNT(*)::int FROM ventas');

beforeAll(async () => {
  await B.prepararBase();
  [admin, vendedor, supervisor] = [await H.entrar('admin'), await H.entrar('vendedor'), await H.entrar('supervisor')];
  gorra = await B.idProducto('PRU-GOR');
  await B.consulta('UPDATE productos SET stock = 1000');
});
beforeEach(async () => {
  await B.consulta(`SET session_replication_role = replica;
    DELETE FROM documentos_fiscales; UPDATE ventas SET configuracion_fiscal_id = NULL, numero_factura = 'VIEJA-' || id WHERE tipo_documento = 'fiscal';
    DELETE FROM configuracion_fiscal; SET session_replication_role = origin;
    UPDATE configuracion_negocio SET razon_social = 'Negocio de Prueba S. A.', rtn = '08011999000001', direccion = 'Calle 1', telefono = '22220000', correo = 'pruebas@example.com'`);
  if ((await B.valor('SELECT regimen_fiscal FROM configuracion_negocio')) !== 'registrado') await regimen('registrado');
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

describe('qué puede emitir cada negocio', () => {
  // Si falla: la caja no sabría por qué no puede dar factura, ni dónde se arregla.
  test('registrado y sin CAI: la factura fiscal se rechaza con el camino para completarla, y la interna sale', async () => {
    const antes = await ventas();
    const r = await cobrar(admin, { tipo_factura: 'fiscal' });
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/no tiene un CAI activo/);
    expect(r.body.enlace).toEqual({ href: '/configuracion/facturacion', texto: 'Completar la configuración fiscal' });
    const v = await cobrar(vendedor, { tipo_factura: 'fiscal' });      // no puede abrir Configuración: no se le manda ahí
    expect([v.status, v.body.enlace]).toEqual([422, undefined]);
    expect(v.body.error).toMatch(/Avísale a quien administra el sistema\.$/);
    expect(await ventas()).toBe(antes);
    expect((await cobrar(vendedor)).body.venta.tipo_documento).toBe('interno');
  });

  // Si falla: un negocio que no es contribuyente podría dar un documento fiscal.
  test('no registrado: solo interna', async () => {
    await regimen('no_registrado');
    const r = await cobrar(admin, { tipo_factura: 'fiscal' });
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/no está registrado en el SAR/);
    expect(r.body.enlace.href).toBe('/configuracion/facturacion');
    expect((await cobrar(vendedor)).body.venta.tipo_documento).toBe('interno');
  });

  // Si falla: con el CAI vencido o agotado el negocio no puede vender, o la caja anuncia un número que no existe.
  test('con el CAI vencido o agotado: la fiscal se rechaza, la interna se puede elegir y la caja lo dice antes de cobrar', async () => {
    await cargarCai();
    expect((await datosDe('/pos')).facturacion).toMatchObject({ modo: 'sar', puedeElegir: true, bloqueo: null });
    for (const [cambio, aviso, error] of [
      ['fecha_limite = hoy_negocio() - 1', /^El CAI venció el /, /ya venció/],
      ['fecha_limite = hoy_negocio(), numero_actual = rango_fin', /^El CAI ya usó todos sus números/, /Se agotó el rango/],
    ]) {
      await B.consulta(`SET session_replication_role = replica; UPDATE configuracion_fiscal SET ${cambio}; SET session_replication_role = origin`);
      expect((await datosDe('/pos')).facturacion.bloqueo).toMatch(aviso);
      const r = await cobrar(admin);
      expect([r.status, r.body.enlace && r.body.enlace.href]).toEqual([422, '/configuracion/facturacion']);
      expect(r.body.error).toMatch(error);
      expect((await cobrar(vendedor, { tipo_factura: 'interna' })).body.venta.tipo_documento).toBe('interno');
    }
  });

  // Si falla: una factura emitida se podría volver interna (o al revés) y saldría de los reportes del SAR.
  test('una venta emitida conserva su tipo y su número', async () => {
    await cargarCai();
    const { body } = await cobrar(vendedor);
    for (const cambio of ["tipo_documento = 'interno'", "numero_factura = 'INT-999999'", 'configuracion_fiscal_id = NULL']) {
      await expect(B.consulta(`UPDATE ventas SET ${cambio} WHERE id = ${body.venta.id}`)).rejects.toThrow(/ya se emitió/);
    }
    const interna = (await cobrar(vendedor, { tipo_factura: 'interna' })).body.venta;
    await expect(B.consulta(`UPDATE ventas SET tipo_documento = 'fiscal' WHERE id = ${interna.id}`)).rejects.toThrow(/ya se emitió/);
    await B.consulta(`UPDATE ventas SET fecha_vencimiento = hoy_negocio() WHERE id = ${interna.id}`);      // lo demás sigue igual
  });
});

describe('la guía de Configuración, Facturación', () => {
  // Si falla: quien carga los datos no sabe qué le falta, o ve «completa» cuando la caja va a rechazar.
  test('señala lo que falta, y se completa al registrar el CAI', async () => {
    await B.consulta("UPDATE configuracion_negocio SET razon_social = NULL, correo = ''");
    const g = await guia();
    expect([g.aplica, g.completa]).toEqual([true, false]);
    expect(g.faltan).toEqual(expect.arrayContaining(['la razón social', 'el correo', 'el CAI', 'el rango autorizado', 'el último número usado', 'la fecha límite']));
    expect((await cargarCai()).body.error).toMatch(/Falta la razón social y el correo/);       // la misma regla, en la base
    await B.consulta("UPDATE configuracion_negocio SET razon_social = 'Negocio de Prueba S. A.', correo = 'pruebas@example.com'");
    const r = await cargarCai();
    expect(r.body.guia).toMatchObject({ completa: true, faltan: [] });
    const apagado = await H.json.put(admin, `/configuracion/cai/${r.body.cais[0].id}/activo`, { activo: false });
    expect(apagado.body.guia.faltan).toEqual(['activar el CAI']);
  });

  // Si falla: a un negocio sin registro se le exigirían datos del SAR que no tiene.
  test('un negocio no registrado no la ve; al registrarse, aparece', async () => {
    expect((await regimen('no_registrado')).body.guia).toMatchObject({ aplica: false, pasos: [] });
    expect((await guia()).aplica).toBe(false);
    expect((await regimen('registrado')).body.guia).toMatchObject({ aplica: true, completa: false });
  });

  // Si falla: la guía existe, pero nadie se entera de que hay que completarla.
  test('Inicio avisa solo a quien puede configurarla, solo si el negocio está registrado y le falta algo', async () => {
    const TITULO = 'Falta completar la facturación con CAI';
    const inicio = async (a) => (await a.get('/')).text;
    expect(await inicio(admin)).toMatch(new RegExp(`${TITULO}[\\s\\S]*href="/configuracion/facturacion"`));
    expect(await inicio(supervisor)).not.toContain(TITULO);
    await cargarCai();
    expect(await inicio(admin)).not.toContain(TITULO);
    await B.consulta('UPDATE configuracion_fiscal SET activo = FALSE');
    await regimen('no_registrado');
    expect(await inicio(admin)).not.toContain(TITULO);
  });
});

describe('el asistente inicial', () => {
  const datos = { direccion: 'Calle de prueba 1', telefono: '22220000', correo: 'pruebas@example.com' };
  const empezar = () => B.consulta(`UPDATE configuracion_negocio SET onboarding_completado = FALSE, onboarding_paso = 2, rtn = NULL;
    UPDATE usuarios SET onboarding_pendiente = TRUE WHERE usuario = 'admin'`);
  const enviar = (extra) => admin.post('/onboarding/2').type('form').send({ ...datos, ...extra });
  const completar = () => B.valor("SELECT completar_onboarding((SELECT id FROM usuarios WHERE usuario = 'admin'))");
  afterEach(() => B.consulta("UPDATE configuracion_negocio SET onboarding_completado = TRUE, onboarding_paso = 6; UPDATE usuarios SET onboarding_pendiente = FALSE"));

  // Si falla: un negocio sin registro no podría terminar de instalar el sistema.
  test('no le pide el RTN a un negocio no registrado; a uno registrado sí', async () => {
    await empezar();
    const sin = await enviar({ regimen: 'registrado', rtn: '' });
    expect([sin.status, /RTN del negocio: son 14 dígitos/.test(sin.text)]).toEqual([422, true]);
    expect((await enviar({ regimen: 'no_registrado', rtn: '123' })).status).toBe(422);      // si lo escribe, tiene que estar bien
    expect((await enviar({ regimen: 'no_registrado', rtn: '' })).status).toBe(302);
    expect(await B.consulta('SELECT rtn, regimen_fiscal FROM configuracion_negocio')).toEqual([{ rtn: null, regimen_fiscal: 'no_registrado' }]);
    await B.consulta("UPDATE configuracion_negocio SET logo_url = 'https://example.com/logo.png', onboarding_paso = 6");
    expect(await completar()).toMatchObject({ ok: true, ya_estaba: false });
  });

  // Si falla: una petición armada a mano terminaría el asistente de un contribuyente sin su RTN.
  test('la base tampoco deja terminar a un negocio registrado sin RTN', async () => {
    await empezar();
    await B.consulta("UPDATE configuracion_negocio SET logo_url = 'https://example.com/logo.png', onboarding_paso = 6");
    await expect(completar()).rejects.toThrow(/Falta el RTN/);
  });
});
