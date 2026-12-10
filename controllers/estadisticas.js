// Estadísticas de ventas: pantalla, datos en JSON (para los filtros sin recargar) y reporte en PDF.
const config = require('../client.config');
const Est = require('../models/estadisticas');
const Negocio = require('../models/negocio');
const Auditoria = require('../models/auditoria');
const Pdf = require('../services/reportesPdfService');
const Csv = require('../utils/csv');
const { ErrorValidacion } = require('../utils/validar');
const { fecha } = require('../utils/formato');

// El insight de cuentas por cobrar sale de Finanzas: solo se calcula si la persona puede ver Finanzas
const contextoCxc = async (req) => (config.funcionalidades.finanzas === true && req.user.tiene('finanzas', 'ver') ? { cxc: await Est.cuentasPorCobrar() } : {});

async function pantalla(req, res, next) {
  try {
    const [hoy, opciones] = await Promise.all([Est.hoy(), Est.opciones()]);
    res.render('estadisticas/index', {
      titulo: 'Estadísticas',
      datos: {
        hoy, periodos: Est.PERIODOS, vendedores: opciones.vendedores, categorias: opciones.categorias,
        puedeVerCartera: req.user.tiene('finanzas', 'ver') && config.funcionalidades.finanzas === true,
        aniosFiscales: await Est.aniosConVentas(hoy),   // Semana 9: para exportar el CSV de un año fiscal completo
      },
    });
  } catch (err) { next(err); }
}

async function datos(req, res, next) {
  try {
    const filtros = Est.leerFiltros(req.query, await Est.hoy());
    res.json(await Est.respuesta(filtros, await contextoCxc(req)));
  } catch (err) { next(err); }
}

async function reportePdf(req, res, next) {
  try {
    const filtros = Est.leerFiltros(req.query, await Est.hoy());
    const [resp, negocio, nombres] = await Promise.all([Est.respuesta(filtros, await contextoCxc(req)), Negocio.obtener(), Est.nombres(filtros.vendedor, filtros.categoria)]);
    const buffer = await Pdf.estadisticas({
      negocio, logo: await Negocio.logo(negocio.logoUrl), color: negocio.colores.primario, ...resp, filtrosNombres: nombres,
    });
    // Un reporte de gestión se exporta con rastro: queda en la auditoría
    await Auditoria.registrar({
      usuarioId: req.user.id, accion: 'exportar_estadisticas', entidad: 'estadisticas',
      descripcion: `Exportó el reporte de estadísticas del ${fecha(resp.rango.desde)} al ${fecha(resp.rango.hasta)}`, ip: req.ip,
    });
    res.set({
      'Content-Type': 'application/pdf', 'Content-Length': buffer.length, 'Cache-Control': 'private, no-store',
      'Content-Disposition': `${req.query.descargar === '1' ? 'attachment' : 'inline'}; filename="estadisticas-${resp.rango.desde}-a-${resp.rango.hasta}.pdf"`,
    });
    res.send(buffer);
  } catch (err) { next(err); }
}

// CSV con una fila por venta (Semana 9). Mismo permiso que el PDF. El período es el de la pantalla o un año
// fiscal completo (?anio=2026). Si el archivo pasa del peso que Vercel deja responder, se pide un período más
// corto (sin cortar filas en silencio). Se descarga (attachment), no se guarda en ninguna caché y queda en la auditoría.
async function exportarCsv(req, res, next) {
  try {
    const filtros = Est.leerFiltrosCsv(req.query, await Est.hoy());
    const r = await Est.ventasParaExportar(filtros);
    const csv = Csv.generar(Est.encabezadosCsv(res.locals.negocioActual.moneda), r.ventas.map(Est.filaCsv));
    const bytes = Buffer.byteLength(csv, 'utf8');
    if (bytes > Est.LIMITE_CSV_BYTES) throw new ErrorValidacion(Est.MENSAJE_CSV_GRANDE);

    const cuantas = `${r.ventas.length} ${r.ventas.length === 1 ? 'venta' : 'ventas'}`;
    const rango = `del ${fecha(r.desde)} al ${fecha(r.hasta)}`;
    await Auditoria.registrar({
      usuarioId: req.user.id, accion: 'exportar_estadisticas_csv', entidad: 'estadisticas',
      descripcion: filtros.anio ? `Exportó a CSV ${cuantas} del año fiscal ${filtros.anio} (${rango})` : `Exportó a CSV ${cuantas} ${rango}`,
      ip: req.ip,
    });
    const nombre = filtros.anio ? `ventas-anio-fiscal-${filtros.anio}.csv` : `ventas-${r.desde}-a-${r.hasta}.csv`;
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nombre}"`,
      'Content-Length': bytes,
      'Cache-Control': 'private, no-store',
    });
    res.send(csv);
  } catch (err) { next(err); }
}

module.exports = { pantalla, datos, reportePdf, exportarCsv };
