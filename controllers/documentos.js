// Arma los datos de un documento (factura, comprobante interno o cotización) y genera su PDF.
const config = require('../client.config');
const Negocio = require('../models/negocio');
const Fiscal = require('../models/fiscal');
const Parametros = require('../models/parametros');
const Pdf = require('../services/pdfService');
const Catalogo = require('../utils/catalogo');
const { partirNumero, numeroCorto } = require('../utils/documentos');
const { fecha, fechaHora, sumarDias, hoyISO } = require('../utils/formato');
const { enLetras } = require('../utils/letras');

// «Los precios incluyen el impuesto» solo se dice si alguna línea lo llevaba y se cobró
const incluyeImpuesto = (incluido, impuesto) => incluido === true && Number(impuesto) > 0;

async function base() {
  const negocio = await Negocio.obtener();
  return {
    negocio,
    logo: await Negocio.logo(negocio.logoUrl),
    color: negocio.colores.primario,
  };
}

// Una venta guardada (venta = resultado de Ventas.obtener)
async function documentoDeVenta(venta) {
  const esFiscal = venta.tipo_documento === 'fiscal';
  const partes = partirNumero(venta.numero_factura);

  let fiscal = null;
  let cliente = venta.cliente_id
    ? { nombre: venta.cliente_nombre, rtn: venta.cliente_rtn, telefono: venta.cliente_telefono, direccion: venta.cliente_direccion, correo: venta.cliente_correo }
    : null;
  if (esFiscal && partes.dieciseis) {
    // La copia del día de la emisión: si el cliente o el negocio cambiaron sus datos, esta factura no
    const doc = await Fiscal.documentoDeVenta(venta.id);
    fiscal = { cai: doc.cai, rangoInicio: doc.rango_desde, rangoFin: doc.rango_hasta, fechaLimite: doc.fecha_limite, pieLegal: doc.pie_legal, emisor: doc.emisor, exoneracion: doc.exoneracion };
    if (cliente) cliente = { ...cliente, nombre: doc.receptor_nombre, rtn: doc.receptor_identificacion, direccion: doc.receptor_direccion };
  } else if (esFiscal) {
    const f = await Fiscal.porCai(partes.prefijo); // anterior a la Fase B1: el CAI va en el número
    fiscal = { cai: partes.prefijo };
    if (f) {
      Object.assign(fiscal, { rangoInicio: f.rango_inicio, rangoFin: f.rango_fin, fechaLimite: f.fecha_limite, pieLegal: f.pie_legal });
    }
  }

  return {
    ...(await base()),
    tipo: esFiscal ? 'fiscal' : 'interno',
    numero: numeroCorto(venta.numero_factura, venta.tipo_documento),
    numeroCompleto: venta.numero_factura,
    fecha: venta.creado_en,
    estado: venta.estado,
    vencimiento: venta.estado === 'P' && !venta.anulada ? venta.fecha_vencimiento : null,
    // Cómo pagó (las ventas de antes de la semana 6 no lo tienen guardado: no se inventa)
    formaPago: venta.metodo_pago ? Catalogo.nombreDe('metodosPago', venta.metodo_pago) : null,
    anulada: venta.anulada
      ? { fecha: fechaHora(venta.anulada_en), por: venta.anulada_por_nombre || '', motivo: venta.motivo_anulacion || '' }
      : null,
    cliente,
    vendedor: venta.vendedor,
    items: venta.items.map((i) => ({
      nombre: i.nombre,
      detalle: i.nombre_variante || '',
      sku: i.sku_variante || i.sku || '',
      esKit: i.es_compuesto,
      cantidad: i.cantidad,
      precio: i.precio_unitario,
      importe: i.subtotal,
    })),
    subtotal: venta.subtotal,
    impuesto: venta.impuesto,
    total: venta.total,
    impuestos: venta.impuestos,
    impuestoIncluido: incluyeImpuesto(venta.precios_incluyen_isv, venta.impuesto),
    totalEnLetras: fiscal && fiscal.emisor && await Parametros.vigente('facturacion.imprimir_total_en_letras') === true ? enLetras(venta.total) : null,
    fiscal,
  };
}

// Una cotización (cot = resultado de Ventas.cotizar)
async function documentoDeCotizacion(cot, vendedor) {
  const dias = config.valoresPorDefecto.diasValidezCotizacion || 15;
  return {
    ...(await base()),
    tipo: 'cotizacion',
    numero: null,
    fecha: new Date(),
    estado: null,
    validez: fecha(sumarDias(hoyISO(), dias)),
    cliente: cot.cliente,
    vendedor,
    items: cot.items,
    subtotal: cot.subtotal,
    impuesto: cot.impuesto,
    total: cot.total,
    impuestos: cot.impuestos,
    impuestoIncluido: incluyeImpuesto(cot.incluido, cot.impuesto),
  };
}

// Responde el PDF directo desde memoria (nada se guarda en disco)
async function enviarPdf(res, documento, nombreArchivo, descargar) {
  const buffer = await Pdf.generar(documento);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Length': buffer.length,
    'Content-Disposition': `${descargar ? 'attachment' : 'inline'}; filename="${nombreArchivo}.pdf"`,
    'Cache-Control': 'private, no-store',
  });
  res.send(buffer);
}

module.exports = { documentoDeVenta, documentoDeCotizacion, enviarPdf };
