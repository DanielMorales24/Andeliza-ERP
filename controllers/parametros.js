// Configuración, Parámetros (Fase A, ADR 007): los valores legales y del negocio con su historial y su fuente.
// Permisos propios (parametros.ver y parametros.editar), que se pueden dar a cualquier rol: el contador los
// trae de fábrica. Las reglas viven en la base (registrar_parametro, anular_parametro); aquí se valida la
// forma de lo que llega y se traduce el valor del formulario (15 %) al que guarda la base (0.15).
const V = require('../utils/validar');
const Parametros = require('../models/parametros');
const { dinero, fecha, fechaHora, hoyISO } = require('../utils/formato');

const aprobar = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (err) { next(err); } };

// Cómo se lee un valor según su tipo
function valorTexto(tipo, valor, unidad) {
  if (valor === null || valor === undefined) return '—';
  switch (tipo) {
    case 'porcentaje': return `${Math.round(Number(valor) * 1000000) / 10000} %`;
    case 'monto': return dinero(Number(valor));
    case 'dias': return `${Number(valor)} ${Number(valor) === 1 ? 'día' : 'días'}`;
    case 'entero': return `${Number(valor)}${unidad ? ' ' + unidad : ''}`;
    case 'booleano': return valor === true ? 'Sí' : 'No';
    case 'tabla': return 'Tabla';
    default: return String(valor);
  }
}

function paraVista(lista) {
  return lista.map((d) => {
    const fila = (v) => ({
      id: Number(v.id),
      valorTexto: valorTexto(d.tipo_valor, v.valor, d.unidad),
      desde: fecha(v.vigente_desde),
      hasta: v.vigente_hasta ? fecha(v.vigente_hasta) : null,
      fuente: v.fuente || '',
      notas: v.notas || '',
      registradoPor: v.registrado_por_nombre || 'Sistema (migración)',
      registradoEn: fechaHora(v.registrado_en),
      vigente: v.vigente === true,
      programado: v.programado === true,   // registrado para una fecha que todavía no llega
      anulado: v.anulado === true,
      anuladoMotivo: v.anulado_motivo || '',
      anuladoPor: v.anulado_por_nombre || '',
      anuladoEn: v.anulado_en ? fechaHora(v.anulado_en) : '',
    });
    return {
      clave: d.clave, nombre: d.nombre, descripcion: d.descripcion || '', modulo: d.modulo, ambito: d.ambito,
      tipo: d.tipo_valor, unidad: d.unidad || '', editable: d.editable === true,
      vigente: d.vigente ? fila(d.vigente) : null,
      historial: d.historial.map(fila),
    };
  });
}

// Del formulario a la base, según el tipo. Los porcentajes se escriben como se leen (15) y se guardan como
// fracción (0.15), igual que tasa_impuesto en el resto del sistema.
function valorDesdeFormulario(tipo, crudo) {
  const t = String(crudo === undefined || crudo === null ? '' : crudo).trim().replace(',', '.');
  if (!t) throw new V.ErrorValidacion('Escribe el valor nuevo.');
  if (['porcentaje', 'monto', 'entero', 'dias'].includes(tipo)) {
    if (!/^-?\d+(\.\d+)?$/.test(t)) throw new V.ErrorValidacion('El valor debe ser un número.');
    const n = Number(t);
    return tipo === 'porcentaje' ? Math.round(n * 10000) / 1000000 : n;
  }
  if (tipo === 'booleano') {
    if (['si', 'sí', 'true', '1'].includes(t.toLowerCase())) return true;
    if (['no', 'false', '0'].includes(t.toLowerCase())) return false;
    throw new V.ErrorValidacion('El valor debe ser sí o no.');
  }
  if (tipo === 'texto') return V.requerido(t, 'El valor', 500);
  throw new V.ErrorValidacion('Este tipo de parámetro todavía no se edita desde la pantalla.');
}

const pagina = aprobar(async (req, res) => {
  res.render('configuracion/parametros', {
    titulo: 'Configuración', seccion: 'parametros',
    datos: { parametros: paraVista(await Parametros.listar()), puedeEditar: req.user.tiene('parametros', 'editar'), hoy: hoyISO() },
  });
});

const datos = aprobar(async (req, res) => {
  res.json({ ok: true, parametros: paraVista(await Parametros.listar()) });
});

const registrar = aprobar(async (req, res) => {
  const clave = V.requerido(req.body.clave, 'El parámetro', 80);
  const def = await Parametros.definicion(clave);
  if (!def) throw new V.ErrorValidacion('Ese parámetro no existe.');
  const valor = valorDesdeFormulario(def.tipo_valor, req.body.valor);
  const vigenteDesde = V.fechaISO(req.body.vigente_desde, 'La fecha desde la que rige');
  if (!vigenteDesde) throw new V.ErrorValidacion('Indica desde qué fecha rige el valor nuevo.');
  const fuente = V.opcional(req.body.fuente, 'La fuente', 500);
  const notas = V.opcional(req.body.notas, 'Las notas', 1000);
  const id = await Parametros.registrar({ clave, valor, vigenteDesde, fuente, notas, usuarioId: req.user.id });
  res.json({ ok: true, id: Number(id), parametros: paraVista(await Parametros.listar()) });
});

const anular = aprobar(async (req, res) => {
  const motivo = V.requerido(req.body.motivo, 'El motivo', 500);
  await Parametros.anular({ id: Number(req.params.id), motivo, usuarioId: req.user.id });
  res.json({ ok: true, parametros: paraVista(await Parametros.listar()) });
});

module.exports = { pagina, datos, registrar, anular, valorDesdeFormulario, valorTexto };
