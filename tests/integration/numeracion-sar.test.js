// Numeración de 16 dígitos, documento fiscal y facturación dual (Fase B1, arts. 10 y 11 del Acuerdo 481-2017).
// Lo que se protege: que un número fiscal nunca se repita, ni salga fuera del rango o de la fecha que autorizó
// el SAR, y que una factura emitida no cambie nunca. Cada prueba dice qué se rompe si falla.
const { Client } = require('pg');
const B = require('../soporte/base');
const H = require('../soporte/http');
const { textoDe } = require('../soporte/pdf');

const CAI = (n) => `AAAAA${n}-BBBBBB-CCCCCC-DDDDDD-EEEEEE-FF`;
let admin;
let vendedor;
let gorra;
let medias;
let cliente;
let puntoA;   // 000-001, el predeterminado
let puntoB;   // 001-001, de una sucursal

// Un CAI activo escrito directo en la base (las reglas son triggers: se aplican igual)
async function activarCai({ punto = puntoA, n = 1, inicio = 1, fin = 500, primero = inicio, vence = 'hoy_negocio() + 60', tipo = '01' } = {}) {
  return Number(await B.valor(
    `INSERT INTO configuracion_fiscal (cai, rango_inicio, rango_fin, primer_numero, numero_actual, fecha_limite, punto_emision_id, tipo_documento)
     VALUES ($1, $2, $3, $4, $4 - 1, ${vence}, $5, $6) RETURNING id`, [CAI(n), inicio, fin, primero, punto, tipo]
  ));
}
// crear_venta como la llama el sistema. Sin opciones es la llamada del código anterior a la Fase B1.
const VENTA = 'SELECT crear_venta($1, NULL, $2::jsonb, $3, $4, $5, NULL, $6, NULL, $7::jsonb) AS r';
const argumentos = ({ producto = gorra, items = null, clienteId = null, opciones = {}, subtotal = 100, estado = 'C' } = {}) => [
  clienteId, JSON.stringify(items || [{ producto_id: producto, cantidad: 1 }]), subtotal, subtotal * 0.15, subtotal * 1.15, estado, opciones === null ? null : JSON.stringify(opciones),
];
const vender = (o) => B.valor(VENTA, argumentos(o));
const conexion = async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); return c; };
const documentoDe = async (ventaId) => (await B.consulta('SELECT * FROM documentos_fiscales WHERE venta_id = $1', [ventaId]))[0];

beforeAll(async () => {
  await B.prepararBase();
  [admin, vendedor] = [await H.entrar('admin'), await H.entrar('vendedor')];
  [gorra, medias] = [await B.idProducto('PRU-GOR'), await B.idProducto('PRU-MED')];
  await B.consulta('UPDATE productos SET stock = 100000');
  cliente = Number(await B.valor("INSERT INTO clientes (nombre, tipo, rtn, direccion) VALUES ('Comercial de Prueba', 'empresa', '08011999000002', 'Avenida 2') RETURNING id"));
  puntoA = Number(await B.valor('SELECT punto_emision_id FROM configuracion_negocio'));
  puntoB = Number(await B.valor(
    `WITH e AS (INSERT INTO establecimientos (codigo, nombre, direccion) VALUES ('001', 'Sucursal Centro', 'Barrio El Centro') RETURNING id)
     INSERT INTO puntos_emision (establecimiento_id, codigo, nombre) SELECT id, '001', 'Caja 1' FROM e RETURNING id`
  ));
});
beforeEach(async () => {
  // Cada prueba empieza sin CAI. Lo emitido no se borra en el sistema real: aquí se limpia por fuera de las reglas
  await B.consulta(`SET session_replication_role = replica;
    DELETE FROM documentos_fiscales; UPDATE ventas SET configuracion_fiscal_id = NULL, numero_factura = 'VIEJA-' || id WHERE tipo_documento = 'fiscal';
    DELETE FROM configuracion_fiscal; SET session_replication_role = origin;`);
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

describe('el número de 16 dígitos', () => {
  // Si falla: la factura sale con un número que el SAR no reconoce (art. 10.7).
  test('lleva establecimiento, punto de emisión, tipo de documento y correlativo', async () => {
    await activarCai();
    await activarCai({ punto: puntoB, n: 2 });
    expect((await vender()).numero_factura).toBe('000-001-01-00000001');
    expect((await vender()).numero_factura).toBe('000-001-01-00000002');
    expect((await vender({ opciones: { punto_emision_id: puntoB } })).numero_factura).toBe('001-001-01-00000001');
  });

  // Si falla: un CAI que llega a medio usar repetiría los números que ya se imprimieron en papel.
  test('un CAI a medio usar sigue desde el próximo número, sin tocar el rango autorizado', async () => {
    await activarCai({ inicio: 1, fin: 500, primero: 238 });
    const r = await vender();
    expect(r.numero_factura).toBe('000-001-01-00000238');
    expect(await documentoDe(r.venta_id)).toMatchObject({ rango_desde: '000-001-01-00000001', rango_hasta: '000-001-01-00000500' });
  });

  // Si falla: se emitirían facturas que el SAR no autorizó.
  test('con el rango agotado o la fecha límite vencida, la venta se rechaza y no queda nada a medias', async () => {
    const id = await activarCai({ inicio: 1, fin: 1 });
    await vender();
    const antes = await B.consulta('SELECT COUNT(*)::int AS ventas, (SELECT stock FROM productos WHERE id = $1) AS stock FROM ventas', [gorra]);
    await expect(vender()).rejects.toThrow(/Se agotó el rango.*000-001-01-00000001/);
    await B.consulta('UPDATE configuracion_fiscal SET activo = FALSE WHERE id = $1', [id]);
    await activarCai({ n: 2, inicio: 2, fin: 10 });
    await B.consulta('SET session_replication_role = replica; UPDATE configuracion_fiscal SET fecha_limite = hoy_negocio() - 1 WHERE activo; SET session_replication_role = origin;');
    await expect(vender()).rejects.toThrow(/venció/);
    expect(await B.consulta('SELECT COUNT(*)::int AS ventas, (SELECT stock FROM productos WHERE id = $1) AS stock FROM ventas', [gorra])).toEqual(antes);
  });

  // Si falla: el último día autorizado se perdería, o se facturaría un día después.
  test('el día de la fecha límite todavía se puede facturar', async () => {
    await activarCai({ vence: 'hoy_negocio()' });
    expect((await vender()).numero_factura).toBe('000-001-01-00000001');
  });

  // Si falla: una sucursal sin CAI daría comprobantes internos sin que nadie lo decidiera.
  test('un punto sin CAI, en un negocio que factura con CAI, se rechaza: nunca pasa solo a interno', async () => {
    await activarCai();
    await expect(vender({ opciones: { punto_emision_id: puntoB } })).rejects.toThrow(/El punto de emisión 001-001 no tiene un CAI activo/);
    expect((await vender({ opciones: { punto_emision_id: puntoB, tipo_documento: 'interno' } })).numero_factura).toMatch(/^INT-\d{6}$/);
  });

  // Si falla: una venta que no se completó dejaría un hueco en la numeración fiscal.
  test('si la venta falla, el número no se pierde', async () => {
    await activarCai();
    await expect(vender({ items: [{ producto_id: gorra, cantidad: 999999 }] })).rejects.toThrow(/Stock insuficiente/);
    expect((await vender()).numero_factura).toBe('000-001-01-00000001');
  });
});

describe('varias cajas a la vez', () => {
  // Si falla: dos facturas con el mismo número, o un hueco entre dos.
  test('40 ventas simultáneas en el mismo punto: números seguidos, sin repetir ni saltar', async () => {
    await activarCai();
    const cajas = await Promise.all(Array.from({ length: 8 }, conexion));
    try {
      const numeros = (await Promise.all(cajas.map(async (c, i) => {
        const suyos = [];
        for (let j = 0; j < 5; j++) suyos.push((await c.query(VENTA, argumentos(i % 2 ? { producto: gorra } : { producto: medias, subtotal: 50 }))).rows[0].r.numero_factura);
        return suyos;
      }))).flat().sort();
      expect(numeros).toEqual(Array.from({ length: 40 }, (_, i) => `000-001-01-${String(i + 1).padStart(8, '0')}`));
    } finally { await Promise.all(cajas.map((c) => c.end())); }
  });

  // Si falla: la numeración de una sucursal haría fila detrás de la de otra.
  test('la numeración de un punto no espera a la de otro', async () => {
    await activarCai();
    await activarCai({ punto: puntoB, n: 2 });
    const [a, b] = [await conexion(), await conexion()];
    try {
      await a.query('BEGIN');
      await a.query("SELECT obtener_siguiente_numero_fiscal($1, '01')", [puntoA]);             // la caja A no ha terminado
      await b.query("SET lock_timeout = '2s'");
      const r = await b.query("SELECT numero FROM obtener_siguiente_numero_fiscal($1, '01')", [puntoB]);
      expect(r.rows[0].numero).toBe('001-001-01-00000001');
      await a.query('ROLLBACK');
    } finally { await a.end(); await b.end(); }
  });

  // Si falla: dos cajas que venden los mismos productos en distinto orden se bloquean entre sí y una pierde la venta.
  test('ventas y anulaciones con los mismos productos en orden cruzado no se traban', async () => {
    await activarCai();
    await activarCai({ punto: puntoB, n: 2 });
    const [a, b] = [await conexion(), await conexion()];
    const ida = [{ producto_id: gorra, cantidad: 1 }, { producto_id: medias, cantidad: 1 }];
    const fallas = [];
    const caja = async (c, items, punto) => {
      for (let i = 0; i < 25; i++) {
        try {
          const r = (await c.query(VENTA, argumentos({ items, subtotal: 150, opciones: { punto_emision_id: punto } }))).rows[0].r;
          if (i % 3 === 0) await c.query("SELECT anular_venta($1, NULL, 'Prueba de concurrencia')", [r.venta_id]);
        } catch (e) { fallas.push(e.message); }
      }
    };
    try {
      await Promise.all([caja(a, ida, puntoA), caja(b, [...ida].reverse(), puntoB)]);
      expect(fallas).toEqual([]);
    } finally { await a.end(); await b.end(); }
  });

  // Si falla: se emitiría un número más de los que autorizó el SAR.
  test('dos cajas que piden el último número: una lo recibe y la otra se rechaza', async () => {
    await activarCai({ inicio: 7, fin: 7 });
    const [a, b] = [await conexion(), await conexion()];
    try {
      const r = await Promise.allSettled([a.query(VENTA, argumentos({ producto: gorra })), b.query(VENTA, argumentos({ producto: medias, subtotal: 50 }))]);
      expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(r.find((x) => x.status === 'rejected').reason.message).toMatch(/Se agotó el rango/);
    } finally { await a.end(); await b.end(); }
  });
});

describe('las reglas del CAI', () => {
  // Si falla: dos CAI podrían dar el mismo número, y el error saldría al cobrar en vez de al configurar.
  test('un solo CAI activo por punto y tipo, y sin rangos que se pisen', async () => {
    const viejo = await activarCai({ inicio: 1, fin: 100 });
    await expect(activarCai({ n: 2, inicio: 101, fin: 200 })).rejects.toThrow(/uq_configuracion_fiscal_activo/);
    await vender();
    await B.consulta('UPDATE configuracion_fiscal SET activo = FALSE WHERE id = $1', [viejo]);
    await expect(activarCai({ n: 2, inicio: 1, fin: 200 })).rejects.toThrow(/exc_configuracion_fiscal_numeros/);
    await activarCai({ n: 2, inicio: 1, fin: 200, primero: 2 });        // el mismo rango corregido, desde el próximo número
    await activarCai({ punto: puntoB, n: 3, inicio: 1, fin: 200 });     // otro punto lleva su propia numeración
  });

  // Si falla: se podría cambiar el CAI o el rango con el que ya se imprimieron facturas.
  test('después de la primera factura el CAI queda congelado; antes, se corrige', async () => {
    const id = await activarCai();
    const cambiar = (sql) => B.consulta(`UPDATE configuracion_fiscal SET ${sql} WHERE id = $1`, [id]);
    await cambiar('rango_fin = 400');
    await vender();
    for (const cambio of ["cai = 'OTRO'", 'rango_inicio = 0', 'rango_fin = 900', 'primer_numero = 2', 'fecha_limite = fecha_limite + 1', `punto_emision_id = ${puntoB}`, "tipo_documento = '07'"]) {
      await expect(cambiar(cambio)).rejects.toThrow(/ya tiene facturas/);
    }
    await expect(cambiar('numero_actual = 0')).rejects.toThrow(/no retrocede/);
    await expect(B.consulta('DELETE FROM configuracion_fiscal WHERE id = $1', [id])).rejects.toThrow(/no se borra/);
    await cambiar("pie_legal = 'Otro pie', activo = FALSE");
  });

  // Si falla: se activaría la facturación fiscal y la factura saldría sin un dato obligatorio (art. 10.1).
  test('para activar un CAI el negocio tiene que estar registrado y con sus datos completos', async () => {
    const conSql = async (cambio, vuelta) => {
      await B.consulta(cambio);
      const error = await activarCai().then(() => 'se activó', (e) => e.message);
      await B.consulta(vuelta);
      return error;
    };
    const con = (cambio, vuelta) => conSql(`UPDATE configuracion_negocio SET ${cambio}`, `UPDATE configuracion_negocio SET ${vuelta}`);
    const regimen = (r) => `SELECT cambiar_regimen_fiscal('${r}', 'gravado_isv_general', (SELECT id FROM usuarios WHERE usuario = 'admin'), NULL)`;
    expect(await con('razon_social = NULL, correo = NULL', "razon_social = 'Negocio de Pruebas, S. de R. L.', correo = 'pruebas@example.com'")).toMatch(/Falta la razón social y el correo/);
    expect(await con("rtn = '123'", "rtn = '08011999000001'")).toMatch(/RTN de 14 dígitos/);
    expect(await conSql(regimen('no_registrado'), regimen('registrado'))).toMatch(/registrado en el SAR/);
    await activarCai();
    await expect(B.consulta('UPDATE configuracion_negocio SET direccion = NULL')).rejects.toThrow(/Falta la dirección/);
    await expect(B.consulta(regimen('no_registrado'))).rejects.toThrow(/CAI activo/);
  });

  // Si falla: se factura con un CAI vencido, o con un documento que el sistema todavía no emite.
  test('no se activa un CAI vencido, agotado o de un tipo que no se emite', async () => {
    await expect(activarCai({ vence: 'hoy_negocio() - 1' })).rejects.toThrow(/venció/);
    await expect(activarCai({ tipo: '07' })).rejects.toThrow(/todavía no se emite/);
    await expect(activarCai({ inicio: 1, fin: 100000000 })).rejects.toThrow(/chk_configuracion_fiscal_numeros/);
    await expect(activarCai({ inicio: 10, fin: 20, primero: 5 })).rejects.toThrow(/chk_configuracion_fiscal_numeros/);
  });

  // Si falla: el número de facturas ya emitidas dejaría de coincidir con el código del local.
  test('un punto con facturas no cambia de código, no se borra, y con CAI activo no se desactiva', async () => {
    const id = await activarCai({ punto: puntoB });
    await expect(B.consulta('UPDATE puntos_emision SET activo = FALSE WHERE id = $1', [puntoB])).rejects.toThrow(/tiene un CAI activo/);
    await expect(B.consulta("UPDATE establecimientos SET activo = FALSE WHERE codigo = '001'")).rejects.toThrow(/tiene un CAI activo/);
    await vender({ opciones: { punto_emision_id: puntoB } });
    await expect(B.consulta("UPDATE puntos_emision SET codigo = '009' WHERE id = $1", [puntoB])).rejects.toThrow(/ya tiene facturas/);
    await expect(B.consulta("UPDATE establecimientos SET codigo = '009' WHERE codigo = '001'")).rejects.toThrow(/ya tiene facturas/);
    await expect(B.consulta('DELETE FROM puntos_emision WHERE id = $1', [puntoB])).rejects.toThrow(/ya se usó/);
    await B.consulta('UPDATE configuracion_fiscal SET activo = FALSE WHERE id = $1', [id]);
    await B.consulta('UPDATE puntos_emision SET activo = FALSE WHERE id = $1', [puntoB]);        // cerrar una sucursal sí se puede
    await expect(vender({ opciones: { punto_emision_id: puntoB, tipo_documento: 'interno' } })).rejects.toThrow(/está inactivo/);
    await B.consulta('UPDATE puntos_emision SET activo = TRUE WHERE id = $1', [puntoB]);
  });
});

describe('el documento fiscal', () => {
  // Si falla: al corregir el nombre de un cliente o mudarse el negocio, las facturas viejas se reimprimen distintas.
  test('guarda el emisor y el receptor tal como eran al emitir', async () => {
    await activarCai({ punto: puntoB });
    const r = await vender({ clienteId: cliente, opciones: { punto_emision_id: puntoB } });
    await B.consulta("UPDATE clientes SET nombre = 'Nombre cambiado' WHERE id = $1", [cliente]);
    await B.consulta("UPDATE configuracion_negocio SET direccion = 'Mudanza'");
    const d = await documentoDe(r.venta_id);
    expect(d).toMatchObject({
      tipo_documento: '01', numero: '001-001-01-00000001', cai: CAI(1), receptor_nombre: 'Comercial de Prueba', receptor_identificacion: '08011999000002',
      estado_transmision: 'no_aplica', caee: null, firma: null, xml: null, transmitido_en: null,
    });
    expect(d.emisor).toEqual({
      razon_social: 'Negocio de Pruebas, S. de R. L.', nombre_comercial: 'Negocio de Pruebas', rtn: '08011999000001', telefono: '22220000',
      correo: 'pruebas@example.com', direccion_casa_matriz: 'Calle de prueba 1',
      establecimiento: { codigo: '001', nombre: 'Sucursal Centro', direccion: 'Barrio El Centro' }, punto_emision: { codigo: '001', nombre: 'Caja 1' },
    });
    await B.consulta("UPDATE clientes SET nombre = 'Comercial de Prueba' WHERE id = $1", [cliente]);
    await B.consulta("UPDATE configuracion_negocio SET direccion = 'Calle de prueba 1'");
  });

  test('sin cliente, el receptor es Consumidor final', async () => {
    await activarCai();
    expect(await documentoDe((await vender()).venta_id)).toMatchObject({ receptor_nombre: 'Consumidor final', receptor_identificacion: null });
  });

  // Si falla: alguien podría alterar una factura ya emitida.
  test('no se edita ni se borra; solo admite los datos de la transmisión electrónica', async () => {
    await activarCai();
    const { venta_id: id } = await vender();
    await expect(B.consulta("UPDATE documentos_fiscales SET receptor_nombre = 'Otro' WHERE venta_id = $1", [id])).rejects.toThrow(/no se modifica/);
    await expect(B.consulta('DELETE FROM documentos_fiscales WHERE venta_id = $1', [id])).rejects.toThrow(/no se modifica/);
    await B.consulta("UPDATE documentos_fiscales SET caee = 'X', estado_transmision = 'aceptado', transmitido_en = NOW(), respuesta = '{}' WHERE venta_id = $1", [id]);
    await expect(B.consulta("UPDATE documentos_fiscales SET estado_transmision = 'cualquiera' WHERE venta_id = $1", [id])).rejects.toThrow(/estado_transmision/);
  });

  // Si falla: un documento quedaría sin la operación que lo respalda.
  test('cada documento tiene exactamente un origen', async () => {
    await activarCai();
    const { venta_id: id } = await vender();
    await expect(B.consulta(
      `INSERT INTO documentos_fiscales (tipo_documento, numero, configuracion_fiscal_id, punto_emision_id, cai, rango_desde, rango_hasta, fecha_limite, emisor, receptor_nombre)
       SELECT tipo_documento, '000-001-01-00000099', configuracion_fiscal_id, punto_emision_id, cai, rango_desde, rango_hasta, fecha_limite, emisor, receptor_nombre
         FROM documentos_fiscales WHERE venta_id = $1`, [id]
    )).rejects.toThrow(/chk_documentos_fiscales_origen/);
  });
});

describe('fiscal o interna', () => {
  // Si falla: un negocio con CAI entrega comprobantes internos sin querer, o uno sin CAI no puede vender.
  test('con CAI activo lo normal es fiscal; interna solo si se pide; sin CAI, siempre interna', async () => {
    expect(await vender()).toMatchObject({ tipo_documento: 'interno', numero_factura: expect.stringMatching(/^INT-\d{6}$/) });
    await expect(vender({ opciones: { tipo_documento: 'fiscal' } })).rejects.toThrow(/no tiene un CAI activo/);
    await activarCai();
    expect(await vender()).toMatchObject({ tipo_documento: 'fiscal' });
    const interna = await vender({ opciones: { tipo_documento: 'interno' } });
    expect(interna.tipo_documento).toBe('interno');
    expect(await documentoDe(interna.venta_id)).toBeUndefined();
    expect(await B.valor('SELECT punto_emision_id FROM ventas WHERE id = $1', [interna.venta_id])).toBe(puntoA);
    const rastro = await B.valor("SELECT detalles FROM auditoria WHERE accion = 'crear_venta' AND entidad_id = $1", [interna.venta_id]);
    expect(rastro).toMatchObject({ tipo_documento: 'interno', con_cai_activo: true });
  });

  // Si falla: entre migrar la base y publicar el código, la caja deja de cobrar.
  test('la llamada del código anterior (sin opciones) sigue funcionando, con el formato que ya usaba', async () => {
    expect(await vender({ opciones: null })).toMatchObject({ tipo_documento: 'interno' });
    await B.consulta("INSERT INTO configuracion_fiscal (cai, rango_inicio, rango_fin, numero_actual, fecha_limite) VALUES ('CAI-FICTICIO', 1, 100, 0, hoy_negocio() + 5)");
    expect(await vender({ opciones: null })).toMatchObject({ tipo_documento: 'fiscal', numero_factura: 'CAI-FICTICIO-00000001' });
  });
});

describe('desde las pantallas', () => {
  const nuevoCai = (cambios = {}) => ({ punto_emision_id: puntoA, cai: CAI(1).toLowerCase(), rango_inicio: '000-001-01-00000001', rango_fin: '000-001-01-00000500', primer_numero: '', fecha_limite: '2099-12-31', pie_legal: '', ...cambios });
  const cobrar = (agente, cambios = {}) => H.json.post(agente, '/pos/cobrar', { items: [{ producto_id: gorra, cantidad: 1 }], metodo_pago: 'efectivo', clave: H.claveCobro(), ...cambios });

  // Si falla: la dueña no puede registrar su CAI, o el error no le dice qué corregir.
  test('registra un CAI copiando el rango como lo entrega el SAR, y explica cada error', async () => {
    const pedir = (c) => H.json.post(admin, '/configuracion/cai', nuevoCai(c));
    expect((await pedir({ cai: 'ABC' })).body.error).toMatch(/XXXXXX-XXXXXX/);
    expect((await pedir({ rango_inicio: '001-001-01-00000001' })).body.error).toMatch(/000-001-01/);
    expect((await pedir({ rango_fin: '0' })).body.error).toMatch(/fin del rango/);
    expect((await pedir({ primer_numero: '501' })).body.error).toMatch(/próximo número/);
    expect((await pedir({ fecha_limite: '2020-01-01' })).body.error).toMatch(/venció/);
    const r = await pedir({ rango_inicio: '1', primer_numero: '000-001-01-00000012' });     // también acepta solo el correlativo
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    expect(r.body.cais[0]).toMatchObject({ cai: CAI(1), prefijo: '000-001-01', rangoInicio: '000-001-01-00000001', rangoFin: '000-001-01-00000500', proximo: '000-001-01-00000012', restantes: 489, activo: true, usado: false });
    expect((await pedir({ cai: CAI(2), rango_inicio: '501', rango_fin: '600' })).body.error).toMatch(/ya tiene un CAI activo/);
    expect((await H.json.post(vendedor, '/configuracion/cai', nuevoCai())).status).toBe(403);
    expect((await cobrar(vendedor)).body.venta).toMatchObject({ tipo_documento: 'fiscal', numero_factura: '000-001-01-00000012', numero_corto: '000-001-01-00000012' });
  });

  // Si falla: un CAI mal escrito no se podría corregir, o se corregiría uno que ya imprimió facturas.
  test('corrige un CAI sin usar, lo apaga y lo enciende', async () => {
    const id = (await H.json.post(admin, '/configuracion/cai', nuevoCai())).body.cais[0].id;
    expect((await H.json.put(admin, `/configuracion/cai/${id}`, nuevoCai({ rango_fin: '300' }))).body.cais[0].rangoFin).toBe('000-001-01-00000300');
    expect((await H.json.put(admin, `/configuracion/cai/${id}/activo`, { activo: false })).body.cais[0].activo).toBe(false);
    expect((await cobrar(vendedor)).body.venta.tipo_documento).toBe('interno');
    expect((await H.json.put(admin, `/configuracion/cai/${id}/activo`, { activo: true })).body.cais[0].activo).toBe(true);
    await cobrar(vendedor);
    expect((await H.json.put(admin, `/configuracion/cai/${id}`, nuevoCai({ rango_fin: '900' }))).body.error).toMatch(/ya tiene facturas/);
  });

  // Si falla: la caja no puede elegir, o elige quien el dueño no autorizó.
  test('la caja elige fiscal o interna; sin el permiso, solo fiscal', async () => {
    const datosPos = async (a) => JSON.parse(/<script type="application\/json" id="datos-pagina">([\s\S]*?)<\/script>/.exec((await a.get('/pos')).text)[1]).facturacion;
    expect(await datosPos(vendedor)).toMatchObject({ modo: 'interno', puedeElegir: false });
    await activarCai();
    expect(await datosPos(vendedor)).toMatchObject({ modo: 'sar', puedeElegir: true, siguiente: '000-001-01-00000001' });
    expect((await cobrar(vendedor, { tipo_factura: 'interna' })).body.venta.tipo_documento).toBe('interno');
    expect((await cobrar(vendedor, { tipo_factura: 'fiscal' })).body.venta.tipo_documento).toBe('fiscal');
    expect((await cobrar(vendedor, { tipo_factura: 'otra' })).status).toBe(422);
    const quitar = "DELETE FROM roles_permisos WHERE permiso_id = (SELECT id FROM permisos WHERE modulo = 'pos' AND accion = 'factura_interna') AND rol_id = (SELECT id FROM roles WHERE nombre = 'vendedor')";
    await B.consulta(quitar);
    expect(await datosPos(vendedor)).toMatchObject({ puedeElegir: false });
    expect((await cobrar(vendedor, { tipo_factura: 'interna' })).status).toBe(403);
    expect((await cobrar(vendedor)).body.venta.tipo_documento).toBe('fiscal');
    await B.consulta("INSERT INTO roles_permisos (rol_id, permiso_id) SELECT r.id, p.id FROM roles r, permisos p WHERE r.nombre = 'vendedor' AND p.modulo = 'pos' AND p.accion = 'factura_interna'");
  });

  // Si falla: Cuentas por cobrar muestra «Factura 00000001», que se repite en cada punto de emisión.
  test('Cuentas por cobrar muestra el número completo; el formato anterior se sigue leyendo', async () => {
    await activarCai();
    const nueva = await vender({ clienteId: cliente, estado: 'P' });
    expect(await B.valor("SELECT referencia FROM v_cxc WHERE origen = 'venta' AND doc_id = $1", [nueva.venta_id])).toBe('Factura 000-001-01-00000001');
    await B.consulta(`SET session_replication_role = replica; UPDATE ventas SET numero_factura = 'CAI-VIEJO-00000077' WHERE id = ${nueva.venta_id}; SET session_replication_role = origin;`);
    expect(await B.valor("SELECT referencia FROM v_cxc WHERE origen = 'venta' AND doc_id = $1", [nueva.venta_id])).toBe('Factura 00000077');
  });

  // Si falla: la reimpresión de una factura fiscal no sale, o la de una venta anterior a la Fase B1 deja de salir.
  test('el PDF de una factura de la sucursal sale de su documento fiscal; el total en letras, solo si se enciende', async () => {
    await activarCai({ punto: puntoB, n: 2 });
    const { venta_id: id } = await vender({ clienteId: cliente, opciones: { punto_emision_id: puntoB } });
    const pdf = async () => { const r = await admin.get(`/facturas/${id}/pdf`).buffer().parse((res, listo) => { const t = []; res.on('data', (x) => t.push(x)); res.on('end', () => listo(null, Buffer.concat(t))); }); return textoDe(r.body); };
    const doc = await documentoDe(id);
    const t = await pdf();
    expect(t).toContain(`No. ${doc.numero}`);
    expect(t).toContain(`Rango autorizado: ${doc.rango_desde} al ${doc.rango_hasta}`);
    expect(t).toContain(`${doc.emisor.establecimiento.nombre}: ${doc.emisor.establecimiento.direccion}`);
    expect(t).toMatch(/Importe gravado 15 %\nL 100\.00\nISV 15 %\nL 15\.00\n/);
    expect(t).not.toContain('Son: ');
    await B.consulta("SELECT registrar_parametro('facturacion.imprimir_total_en_letras', 'true', hoy_negocio(), NULL, 'Prueba', NULL)");
    expect(await pdf()).toContain('Son: CIENTO QUINCE LEMPIRAS CON 00/100');
  });

  // Si falla: al subir la tasa, una factura vieja se reimprimiría con la tasa nueva junto al ISV que sí se cobró.
  test('después de cambiar la tasa, la factura se reimprime con la que tenía', async () => {
    await activarCai();
    const { venta_id: id } = await vender({ clienteId: cliente });
    await B.consulta("SELECT registrar_parametro('impuestos.isv_general', '0.16', hoy_negocio(), 'Fuente de prueba', NULL, NULL)");
    const r = await admin.get(`/facturas/${id}/pdf`).buffer().parse((res, listo) => { const t = []; res.on('data', (x) => t.push(x)); res.on('end', () => listo(null, Buffer.concat(t))); });
    expect(textoDe(r.body)).toMatch(/Importe gravado 15 %\nL 100\.00\nISV 15 %\nL 15\.00\n/);
  });
});
