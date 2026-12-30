const config = require('../client.config');
const V = require('../utils/validar');
const { numeroCorto } = require('../utils/documentos');
const { hoyISO, sumarDias } = require('../utils/formato');
const { unidadesDecimales } = require('../utils/unidades');
const Pos = require('../models/pos');
const Ventas = require('../models/ventas');
const Impuestos = require('../models/impuestos');
const Fiscal = require('../models/fiscal');
const Clientes = require('../models/clientes');
const { normalizar: normalizarCliente } = require('./clientes');
const Documentos = require('./documentos');
const Telegram = require('../services/telegramService');
const Avisos = require('../services/avisosService');
const { enSegundoPlano } = require('../utils/segundoPlano');

// Con qué se factura, y si la persona puede elegir. El indicador «con qué factura sale» está siempre en la caja; es
// además un selector con un CAI activo y para quien tiene el permiso, que de fábrica es todo el que cobra (ADR 014)
async function facturacionPara(usuario) {
  const f = await Fiscal.modoFacturacion();
  return { ...f, puedeElegir: f.modo === 'sar' && usuario.tiene('pos', 'factura_interna') };
}

async function index(req, res, next) {
  try {
    const [productos, clientes, facturacion, isv] = await Promise.all([
      Pos.catalogo(), Pos.clientes(), facturacionPara(req.user), Impuestos.reglas(),
    ]);
    const datos = {
      productos,
      clientes,
      facturacion,
      isv,   // las tasas y las reglas con que la caja calcula lo mismo que el servidor (public/js/totales.js)
      // Métodos de pago que este negocio usa (Configuración > Catálogo del negocio), como [[clave, nombre, cuenta]].
      // La cuenta (Caja o Bancos, client.config.js) solo se muestra en el asistente de cobro: «Entra a Caja».
      metodosPago: require('../utils/catalogo').pares('metodosPago', res.locals.negocioActual.catalogo.metodosPago)
        .map(([clave, nombre]) => [clave, nombre, (config.catalogo.metodosPago.find((m) => m.clave === clave) || {}).cuenta || '']),
      tiposVariante: require('../utils/catalogo').tiposTodos(),   // todos los del catálogo: una variante se vende aunque su tipo ya no esté activo
      unidadesDecimales: unidadesDecimales(),
      usuarioId: req.user.id,
      hoy: hoyISO(),
      telegram: Telegram.configurado(),   // el paso «¿Avisar al cliente por Telegram?» solo existe si la instancia tiene bot
      permisos: {
        facturas: req.user.tieneAlguno([['facturas', 'ver'], ['facturas', 'ver_propias']]) && config.funcionalidades.facturas === true,
        crearCliente: req.user.tiene('clientes', 'crear'),
        cobrar: req.user.tiene('pos', 'crear'),
        configurar: req.user.tiene('configuracion', 'ver'),
      },
    };
    res.render('pos/index', { titulo: 'Punto de venta', datos });
  } catch (err) {
    next(err);
  }
}

// Para refrescar el stock, los precios, las tasas y el próximo número sin recargar la pantalla
async function catalogo(req, res, next) {
  try {
    const [productos, facturacion, isv] = await Promise.all([Pos.catalogo(), facturacionPara(req.user), Impuestos.reglas()]);
    res.json({ productos, facturacion, isv });
  } catch (err) {
    next(err);
  }
}

// Alta rápida de cliente desde el POS (también la puede usar el vendedor)
async function crearCliente(req, res, next) {
  try {
    const datos = normalizarCliente(req.body);
    datos.activo = true;
    const id = await Clientes.crear(datos);
    const c = await Clientes.obtener(id);
    res.status(201).json({ ok: true, cliente: { id: c.id, nombre: c.nombre, telefono: c.telefono, rtn: c.rtn } });
  } catch (err) {
    next(err);
  }
}

const tipoDocumento = (eleccion) => ({ fiscal: 'fiscal', interna: 'interno' })[eleccion] || null;

// Los datos del comprador exonerado (art. 11.4). null si la venta no es exonerada; si lo es y no trae ninguno,
// la base la rechaza y dice qué falta.
function datosDeExoneracion(crudo) {
  if (!crudo || typeof crudo !== 'object') return null;
  return {
    orden_compra: V.opcional(crudo.orden_compra, 'La orden de compra exenta', 60),
    constancia: V.opcional(crudo.constancia, 'La constancia de exonerado', 60),
    registro_sag: V.opcional(crudo.registro_sag, 'El registro de la SAG', 60),
  };
}

// Valida las líneas que manda el navegador y junta las repetidas (mismo producto y variante)
function normalizarItems(crudo) {
  if (!Array.isArray(crudo) || crudo.length === 0) throw new V.ErrorValidacion('El carrito está vacío.');
  if (crudo.length > 200) throw new V.ErrorValidacion('Una venta no puede tener más de 200 líneas.');

  const juntos = new Map();
  crudo.forEach((c, i) => {
    if (!c || typeof c !== 'object') throw new V.ErrorValidacion(`La línea ${i + 1} del carrito no es válida.`);
    const productoId = V.idOpcional(c.producto_id, `El producto de la línea ${i + 1}`);
    if (!productoId) throw new V.ErrorValidacion(`La línea ${i + 1} no tiene producto.`);
    const varianteId = V.idOpcional(c.variante_id, `La variante de la línea ${i + 1}`);

    const texto = V.texto(c.cantidad);
    const cantidad = V.numero(texto, `La cantidad de la línea ${i + 1}`, { min: 0, max: 100000, defecto: 0 });
    if (!(cantidad > 0)) throw new V.ErrorValidacion(`La cantidad de la línea ${i + 1} debe ser mayor que cero.`);

    const clave = `${productoId}:${varianteId || 0}`;
    const previo = juntos.get(clave);
    if (previo) previo.cantidad = Math.round((previo.cantidad + cantidad) * 100) / 100;
    else juntos.set(clave, { producto_id: productoId, variante_id: varianteId, cantidad });
  });
  return [...juntos.values()];
}

function resumenVenta(v) {
  return {
    id: v.id,
    numero_factura: v.numero_factura,
    numero_corto: numeroCorto(v.numero_factura, v.tipo_documento),
    tipo_documento: v.tipo_documento,
    estado: v.estado,
    metodo_pago: v.metodo_pago,
    metodo_nombre: v.metodo_pago ? require('../utils/catalogo').nombreDe('metodosPago', v.metodo_pago) : '',
    subtotal: v.subtotal,
    impuesto: v.impuesto,
    total: v.total,
    cliente: v.cliente_nombre || 'Consumidor Final',
    creado_en: v.creado_en,
    fecha_vencimiento: v.fecha_vencimiento,
    items: v.items.map((i) => ({
      nombre: i.nombre, detalle: i.nombre_variante || '', cantidad: i.cantidad, precio: i.precio_unitario, importe: i.subtotal,
    })),
  };
}

async function cobrar(req, res, next) {
  try {
    const b = req.body || {};
    const clienteId = V.idOpcional(b.cliente_id, 'El cliente');
    const items = normalizarItems(b.items);

    let clave = null;
    if (b.clave !== undefined && b.clave !== null && b.clave !== '') {
      clave = V.texto(b.clave);
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(clave)) throw new V.ErrorValidacion('La clave del cobro no es válida.');
    }

    // Vencimiento (solo para ventas a crédito): hoy o después, hasta 10 años
    const pendiente = V.booleano(b.pendiente);
    // Venta de contado: el método de pago debe ser uno de los activos del negocio. Si no llega (una pestaña
    // abierta con la versión anterior), se usa el primero activo. Una venta pendiente no lleva método.
    const activos = res.locals.negocioActual.catalogo.metodosPago;
    const metodoPago = pendiente ? null : V.eleccion(b.metodo_pago, 'El método de pago', activos, activos[0]);
    const fechaVencimiento = pendiente ? V.fechaISO(b.fecha_vencimiento, 'La fecha de vencimiento') : null;
    if (fechaVencimiento && (fechaVencimiento < hoyISO() || fechaVencimiento > sumarDias(hoyISO(), 3650))) {
      throw new V.ErrorValidacion('La fecha de vencimiento debe ser de hoy en adelante.');
    }

    // Fiscal o interna (Fase B1). Sin elegir, decide la base: fiscal si hay un CAI activo. Pedir una interna
    // necesita su permiso solo cuando hay un CAI: sin él, todas las ventas son internas.
    const eleccion = V.texto(b.tipo_factura) ? V.eleccion(b.tipo_factura, 'El tipo de factura', ['fiscal', 'interna']) : null;
    if (eleccion === 'interna' && !req.user.tiene('pos', 'factura_interna') && (await Fiscal.modoFacturacion()).modo === 'sar') {
      return res.status(403).json({ error: 'Tu rol no puede dar una factura interna cuando el negocio factura con CAI.' });
    }

    // «Notificar por Telegram» (Semana 9, ADR-004): no cambia la venta, solo si se avisa al cliente
    const notificar = V.booleano(b.notificar_telegram);

    const r = await Ventas.crear({
      clienteId, usuarioId: req.user.id, items, pendiente, clave, fechaVencimiento, metodoPago, tipo: tipoDocumento(eleccion),
      exoneracion: datosDeExoneracion(b.exoneracion),
      // Lo que mostraba la pantalla. Una pestaña abierta con la versión anterior no lo manda: se cobra lo que corresponda
      totalVisto: b.total === undefined ? null : V.numero(b.total, 'El total'),
    });

    // Solo una venta NUEVA avisa: el reintento de un cobro que ya había llegado (repetida) no avisa otra vez.
    // Se decide antes de responder (una consulta rápida) y el mensaje sale después, sin hacer esperar a la caja.
    let telegram = null;
    if (notificar && !r.repetida) {
      const aviso = await Avisos.prepararAvisoDeVenta(r.venta, res.locals.negocioActual.nombre);
      telegram = aviso.estado;
      if (aviso.enviar) enSegundoPlano(aviso.enviar);
    }
    // Alerta a los administradores que vincularon su Telegram (ADR-005): toda venta NUEVA, marque o no la caja la
    // casilla del cliente. Todo después de responder: ni la consulta ni el envío hacen esperar a la caja.
    if (!r.repetida && Telegram.configurado()) enSegundoPlano(() => Avisos.avisarVentaADuenos(r.venta));
    res.status(r.repetida ? 200 : 201).json({ ok: true, repetida: r.repetida, venta: resumenVenta(r.venta), telegram });
  } catch (err) {
    next(err);
  }
}

// Se abre en otra pestaña desde un formulario: llega un campo "datos" con el JSON del carrito
async function cotizacion(req, res, next) {
  try {
    const datos = V.json(req.body.datos, 'Los datos de la cotización');
    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw new V.ErrorValidacion('Los datos de la cotización no son válidos.');
    const items = normalizarItems(datos.items);
    const cot = await Ventas.cotizar({ clienteId: V.idOpcional(datos.cliente_id, 'El cliente'), items, tipo: tipoDocumento(datos.tipo_factura) });
    const documento = await Documentos.documentoDeCotizacion(cot, req.user.nombre);
    await Documentos.enviarPdf(res, documento, 'cotizacion', false);
  } catch (err) {
    next(err);
  }
}

module.exports = { index, catalogo, crearCliente, cobrar, cotizacion, normalizarItems };
