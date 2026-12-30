// Configuración, Facturación (Fase B1): el CAI del SAR y los establecimientos y puntos de emisión.
// Solo el administrador. Las reglas que protegen la numeración viven en la base; aquí se valida la forma de
// lo que llega y se deja en la auditoría quién cambió qué.
const V = require('../utils/validar');
const Negocio = require('../models/negocio');
const Establecimientos = require('../models/establecimientos');
const Auditoria = require('../models/auditoria');
const Parametros = require('../models/parametros');
const { hoyISO } = require('../utils/formato');

const aprobar = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (err) { next(err); } };
const auditar = (req, accion, entidad, entidadId, descripcion, detalles) => Auditoria.registrar({ usuarioId: req.user.id, accion, entidad, entidadId, descripcion, detalles, ip: req.ip });

// ======================= CAI =======================

const formatoFiscal = (f) => (f ? {
  activo: f.activo, cai: f.cai, rangoInicio: f.rango_inicio, rangoFin: f.rango_fin, numeroActual: f.numero_actual,
  fechaLimite: f.fecha_limite, tasaPct: Math.round(Number(f.tasa_impuesto) * 10000) / 100, pieLegal: f.pie_legal || '',
} : null);

const pagina = aprobar(async (req, res) => {
  const [efectivo, fiscal, modo, tasasImpuesto, establecimientos] = await Promise.all([
    Negocio.obtener(), Negocio.fiscalParaFormulario(), Negocio.modoFacturacion(), Parametros.tasasDeImpuestoVigentes(), Establecimientos.listar(),
  ]);
  res.render('configuracion/facturacion', {
    titulo: 'Configuración', seccion: 'facturacion',
    datos: {
      fiscal: formatoFiscal(fiscal), modo, tasasImpuesto, establecimientos,
      tasaPorDefecto: Math.round(efectivo.tasaImpuesto * 10000) / 100,
      direccionNegocio: efectivo.direccion || '',
      hoy: hoyISO(),
    },
  });
});

// El interruptor del SAR: encendido = se factura con CAI; apagado = comprobantes internos
const guardarFacturacion = aprobar(async (req, res) => {
  const sar = V.booleano(req.body.sar);

  if (!sar) {
    const habia = await Negocio.apagarFiscal();
    if (habia) {
      await Auditoria.registrar({ usuarioId: req.user.id, accion: 'desactivar_sar', entidad: 'configuracion_fiscal', descripcion: 'Desactivó la facturación con CAI del SAR: las ventas nuevas serán comprobantes internos', ip: req.ip });
    }
    return res.json({ ok: true, modo: await Negocio.modoFacturacion(), fiscal: formatoFiscal(await Negocio.fiscalParaFormulario()) });
  }

  const cai = V.requerido(req.body.cai, 'El CAI', 100).toUpperCase();
  if (!/^[A-Z0-9]{6}(-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$/.test(cai)) {
    throw new V.ErrorValidacion('El CAI debe tener el formato XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX-XX.');
  }
  const rangoInicio = V.enteroPositivo(req.body.rango_inicio, 'El inicio del rango');
  const rangoFin = V.enteroPositivo(req.body.rango_fin, 'El fin del rango');
  if (rangoFin < rangoInicio) throw new V.ErrorValidacion('El fin del rango no puede ser menor que el inicio.');
  const fechaLimite = V.fechaISO(req.body.fecha_limite, 'La fecha límite');
  if (!fechaLimite) throw new V.ErrorValidacion('La fecha límite de emisión es obligatoria.');
  if (fechaLimite < hoyISO()) throw new V.ErrorValidacion('La fecha límite del CAI ya venció: no se puede activar un CAI vencido.');
  // Solo una tasa vigente de la tabla parametros (Fase A): antes se escribía a mano, de 0 a 100
  const tasaPct = Number(String(req.body.tasa === undefined || req.body.tasa === null ? '' : req.body.tasa).replace(',', '.'));
  if (!(await Parametros.tasasDeImpuestoVigentes()).some((t) => t.valor === tasaPct)) {
    throw new V.ErrorValidacion('La tasa de impuesto no es válida: elige una de las vigentes (Configuración, Parámetros).');
  }
  const pieLegal = V.opcional(req.body.pie_legal, 'El pie legal', 500);

  const r = await Negocio.guardarFiscal({ cai, rangoInicio, rangoFin, fechaLimite, tasa: Math.round(tasaPct * 100) / 10000, pieLegal });
  await Auditoria.registrar({
    usuarioId: req.user.id, accion: 'activar_sar', entidad: 'configuracion_fiscal', entidadId: r.id,
    descripcion: `${r.nuevo ? 'Activó un CAI nuevo' : 'Actualizó el CAI activo'} (${cai}, rango ${rangoInicio} a ${rangoFin}, vence ${fechaLimite})`,
    detalles: { cai, rangoInicio, rangoFin, fechaLimite, tasaPct }, ip: req.ip,
  });
  res.json({ ok: true, modo: await Negocio.modoFacturacion(), fiscal: formatoFiscal(await Negocio.fiscalParaFormulario()) });
});

// ======================= ESTABLECIMIENTOS Y PUNTOS DE EMISIÓN =======================

const idDeRuta = (req) => Number(req.params.id);
const responder = async (res) => res.json({ ok: true, establecimientos: await Establecimientos.listar() });
const noEsta = (res, que) => res.status(404).json({ error: `No se encontró ${que}.` });

function codigoSAR(valor, etiqueta) {
  const t = V.texto(valor);
  if (!/^[0-9]{3}$/.test(t)) throw new V.ErrorValidacion(`${etiqueta} son tres dígitos, como los asignó el SAR (por ejemplo, 001).`);
  return t;
}
const datosEstablecimiento = (b) => ({
  codigo: codigoSAR(b.codigo, 'El código del establecimiento'),
  nombre: V.requerido(b.nombre, 'El nombre del establecimiento', 150),
  direccion: V.opcional(b.direccion, 'La dirección', 255),
  activo: V.booleano(b.activo, true),
});
const datosPunto = (b) => ({
  codigo: codigoSAR(b.codigo, 'El código del punto de emisión'),
  nombre: V.requerido(b.nombre, 'El nombre del punto de emisión', 150),
  activo: V.booleano(b.activo, true),
});

const crearEstablecimiento = aprobar(async (req, res) => {
  const d = datosEstablecimiento(req.body);
  const r = await Establecimientos.crear(d);
  await auditar(req, 'crear_establecimiento', 'establecimientos', r.id, `Creó el establecimiento ${d.codigo} ${d.nombre}`, d);
  await responder(res);
});

const actualizarEstablecimiento = aprobar(async (req, res) => {
  const d = datosEstablecimiento(req.body);
  const r = await Establecimientos.actualizar(idDeRuta(req), d);
  if (!r) return noEsta(res, 'el establecimiento');
  await auditar(req, 'actualizar_establecimiento', 'establecimientos', r.id, `Actualizó el establecimiento ${d.codigo} ${d.nombre}${d.activo ? '' : ' (inactivo)'}`, d);
  await responder(res);
});

const eliminarEstablecimiento = aprobar(async (req, res) => {
  const r = await Establecimientos.eliminar(idDeRuta(req));
  if (!r) return noEsta(res, 'el establecimiento');
  await auditar(req, 'eliminar_establecimiento', 'establecimientos', idDeRuta(req), `Borró el establecimiento ${r.codigo}, que nunca se usó`);
  await responder(res);
});

const crearPunto = aprobar(async (req, res) => {
  const d = { ...datosPunto(req.body), establecimientoId: V.idOpcional(req.body.establecimiento_id, 'El establecimiento') };
  if (!d.establecimientoId) throw new V.ErrorValidacion('Elige el establecimiento del punto de emisión.');
  const r = await Establecimientos.crearPunto(d);
  await auditar(req, 'crear_punto_emision', 'puntos_emision', r.id, `Creó el punto de emisión ${d.codigo} ${d.nombre}`, d);
  await responder(res);
});

const actualizarPunto = aprobar(async (req, res) => {
  const d = datosPunto(req.body);
  const r = await Establecimientos.actualizarPunto(idDeRuta(req), d);
  if (!r) return noEsta(res, 'el punto de emisión');
  await auditar(req, 'actualizar_punto_emision', 'puntos_emision', r.id, `Actualizó el punto de emisión ${d.codigo} ${d.nombre}${d.activo ? '' : ' (inactivo)'}`, d);
  await responder(res);
});

const eliminarPunto = aprobar(async (req, res) => {
  const r = await Establecimientos.eliminarPunto(idDeRuta(req));
  if (!r) return noEsta(res, 'el punto de emisión');
  await auditar(req, 'eliminar_punto_emision', 'puntos_emision', idDeRuta(req), `Borró el punto de emisión ${r.codigo}, que nunca se usó`);
  await responder(res);
});

const elegirPunto = aprobar(async (req, res) => {
  const r = await Establecimientos.elegirPredeterminado(idDeRuta(req));
  if (!r) return noEsta(res, 'el punto de emisión');
  await auditar(req, 'elegir_punto_emision', 'puntos_emision', idDeRuta(req), `Eligió ${r.prefijo} como punto de emisión predeterminado`);
  await responder(res);
});

module.exports = {
  pagina, guardarFacturacion,
  crearEstablecimiento, actualizarEstablecimiento, eliminarEstablecimiento,
  crearPunto, actualizarPunto, eliminarPunto, elegirPunto,
};
