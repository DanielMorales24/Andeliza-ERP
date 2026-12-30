// Configuración, Facturación (Fase B1): el CAI del SAR y los establecimientos y puntos de emisión.
// Solo el administrador. Las reglas que protegen la numeración viven en la base; aquí se valida la forma de
// lo que llega y se deja en la auditoría quién cambió qué.
const V = require('../utils/validar');
const Negocio = require('../models/negocio');
const Fiscal = require('../models/fiscal');
const Impuestos = require('../models/impuestos');
const Establecimientos = require('../models/establecimientos');
const Auditoria = require('../models/auditoria');
const { hoyISO, fecha } = require('../utils/formato');

const aprobar = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (err) { next(err); } };
const auditar = (req, accion, entidad, entidadId, descripcion, detalles) => Auditoria.registrar({ usuarioId: req.user.id, accion, entidad, entidadId, descripcion, detalles, ip: req.ip });

// ======================= CAI =======================

const dieciseis = (prefijo, n) => `${prefijo}-${String(n).padStart(8, '0')}`;
const formatoCai = (f) => {
  const numero = (n) => (f.prefijo ? dieciseis(f.prefijo, n) : String(n));
  return {
    id: f.id, cai: f.cai, activo: f.activo, puntoId: f.punto_emision_id, prefijo: f.prefijo, punto: f.punto || '',
    rangoInicio: numero(f.rango_inicio), rangoFin: numero(f.rango_fin), restantes: f.restantes,
    proximo: f.restantes > 0 ? numero(f.numero_actual + 1) : null,
    fechaLimite: f.fecha_limite, fechaTexto: fecha(f.fecha_limite), dias: f.dias, pieLegal: f.pie_legal || '',
    usado: f.usado === true, anterior: f.punto_emision_id === null,   // registrado antes de la Fase B1: solo historial
  };
};
const estadoCais = async () => ({ ok: true, cais: (await Fiscal.listarCais()).map(formatoCai), modo: await Fiscal.modoFacturacion(), guia: await Fiscal.guia() });

// El régimen y las reglas del ISV, con los impuestos que un producto podría llevar si el negocio se registra
async function estadoIsv() {
  const r = await Impuestos.reglas();
  return { ok: true, isv: { ...r, impuestos: r.impuestos.filter((i) => i.tipo !== 'no_gravado') }, guia: await Fiscal.guia() };
}

const pagina = aprobar(async (req, res) => {
  const [efectivo, cais, establecimientos, isv] = await Promise.all([Negocio.obtener(), estadoCais(), Establecimientos.listar(), estadoIsv()]);
  res.render('configuracion/facturacion', {
    titulo: 'Configuración', seccion: 'facturacion',
    datos: { cais: cais.cais, modo: cais.modo, guia: cais.guia, establecimientos, isv: isv.isv, direccionNegocio: efectivo.direccion || '', hoy: hoyISO() },
  });
});

// ======================= RÉGIMEN FISCAL E ISV =======================

// Cambia el régimen y el impuesto de todos los productos a la vez; la base lo deja en la auditoría
const cambiarRegimen = aprobar(async (req, res) => {
  const regimen = V.eleccion(req.body.regimen, 'El régimen fiscal', ['registrado', 'no_registrado']);
  const r = await Impuestos.cambiarRegimen({ regimen, impuesto: V.texto(req.body.impuesto), usuarioId: req.user.id, ip: req.ip });
  res.json({ ...(await estadoIsv()), productos: r.productos });
});

const guardarIsv = aprobar(async (req, res) => {
  const actuales = await Impuestos.reglas();
  if (actuales.regimen !== 'registrado') throw new V.ErrorValidacion('El negocio no está registrado en el SAR: no hay ISV que configurar.');
  const porDefecto = V.eleccion(req.body.impuesto_defecto, 'El impuesto de los productos nuevos', Impuestos.paraProductos(actuales).map((i) => i.clave));
  const internas = V.eleccion(req.body.internas, 'El ISV de las facturas internas', ['incluir', 'no_incluir']);
  await Impuestos.guardarOpciones(porDefecto, internas);
  await auditar(req, 'actualizar_isv', 'configuracion_negocio', 1,
    `Los productos nuevos nacen con «${actuales.impuestos.find((i) => i.clave === porDefecto).nombre}»; las facturas internas ${internas === 'incluir' ? 'cobran ISV' : 'no cobran ISV'}`);
  res.json(await estadoIsv());
});

// Un número del rango, como lo entrega el SAR (000-001-01-00000001) o solo su correlativo (1). Con el número
// completo se comprueba que el CAI sea del punto elegido: es el error más fácil de cometer al copiarlo.
function correlativo(valor, etiqueta, prefijo) {
  const t = V.texto(valor);
  const partes = /^(\d{3}-\d{3}-\d{2})-(\d{8})$/.exec(t);
  if (partes && partes[1] !== prefijo) {
    throw new V.ErrorValidacion(`${etiqueta} (${t}) no es del punto de emisión elegido: sus números empiezan por ${prefijo}.`);
  }
  return V.enteroPositivo(partes ? partes[2] : t, etiqueta);
}

async function datosCai(b) {
  const puntoId = V.idOpcional(b.punto_emision_id, 'El punto de emisión');
  const punto = (await Establecimientos.listar()).flatMap((e) => e.puntos).find((p) => p.id === puntoId);
  if (!punto) throw new V.ErrorValidacion('Elige el punto de emisión del CAI.');
  const prefijo = `${punto.prefijo}-01`;
  const cai = V.requerido(b.cai, 'El CAI', 100).toUpperCase();
  if (!/^[A-Z0-9]{6}(-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$/.test(cai)) {
    throw new V.ErrorValidacion('El CAI debe tener el formato XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX-XX.');
  }
  const rangoInicio = correlativo(b.rango_inicio, 'El inicio del rango', prefijo);
  const rangoFin = correlativo(b.rango_fin, 'El fin del rango', prefijo);
  if (rangoFin < rangoInicio) throw new V.ErrorValidacion('El fin del rango no puede ser menor que el inicio.');
  if (rangoFin > 99999999) throw new V.ErrorValidacion('El correlativo tiene ocho dígitos como máximo.');
  const primerNumero = V.texto(b.primer_numero) ? correlativo(b.primer_numero, 'El próximo número a emitir', prefijo) : rangoInicio;
  if (primerNumero < rangoInicio || primerNumero > rangoFin) {
    throw new V.ErrorValidacion(`El próximo número a emitir debe estar dentro del rango autorizado (${rangoInicio} a ${rangoFin}).`);
  }
  const fechaLimite = V.fechaISO(b.fecha_limite, 'La fecha límite');
  if (!fechaLimite) throw new V.ErrorValidacion('La fecha límite de emisión es obligatoria.');
  if (fechaLimite < hoyISO()) throw new V.ErrorValidacion('La fecha límite del CAI ya venció: no se puede usar.');
  return { puntoId, prefijo, cai, rangoInicio, rangoFin, primerNumero, fechaLimite, pieLegal: V.opcional(b.pie_legal, 'El pie legal', 500) };
}
const describir = (d) => `${d.cai}, del ${dieciseis(d.prefijo, d.rangoInicio)} al ${dieciseis(d.prefijo, d.rangoFin)}, vence ${d.fechaLimite}`;

const crearCai = aprobar(async (req, res) => {
  const d = await datosCai(req.body);
  const r = await Fiscal.crearCai(d);
  await auditar(req, 'activar_sar', 'configuracion_fiscal', r.id, `Activó un CAI nuevo (${describir(d)})`, d);
  res.json(await estadoCais());
});

const actualizarCai = aprobar(async (req, res) => {
  const d = await datosCai(req.body);
  const r = await Fiscal.actualizarCai(Number(req.params.id), d);
  if (!r) return res.status(404).json({ error: 'No se encontró el CAI.' });
  await auditar(req, 'actualizar_cai', 'configuracion_fiscal', r.id, `Corrigió un CAI (${describir(d)})`, d);
  res.json(await estadoCais());
});

const cambiarEstadoCai = aprobar(async (req, res) => {
  const activo = V.booleano(req.body.activo);
  const r = await Fiscal.cambiarEstadoCai(Number(req.params.id), activo);
  if (!r) return res.status(404).json({ error: 'No se encontró el CAI.' });
  await auditar(req, activo ? 'activar_sar' : 'desactivar_sar', 'configuracion_fiscal', r.id, `${activo ? 'Activó' : 'Apagó'} el CAI ${r.cai}`);
  res.json(await estadoCais());
});

// ======================= ESTABLECIMIENTOS Y PUNTOS DE EMISIÓN =======================

const idDeRuta = (req) => Number(req.params.id);
const responder = async (res) => res.json({ ok: true, establecimientos: await Establecimientos.listar(), guia: await Fiscal.guia() });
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
  pagina, cambiarRegimen, guardarIsv, crearCai, actualizarCai, cambiarEstadoCai,
  crearEstablecimiento, actualizarEstablecimiento, eliminarEstablecimiento,
  crearPunto, actualizarPunto, eliminarPunto, elegirPunto,
};
