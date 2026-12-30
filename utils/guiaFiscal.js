// La guía de Configuración, Facturación (Fase B1, ADR 014): qué datos tiene y qué le falta a un negocio registrado en
// el SAR para dar facturas con CAI, en tres pasos. Solo describe lo que hay en la base: quien decide si una factura
// sale es la base (db/funciones/10_facturacion.sql). Un negocio no registrado no tiene nada que completar.
const { fecha } = require('./formato');

// f: { regimen, faltan: claves del negocio que faltan (datos_fiscales_faltantes), negocio, punto, cai }  (models/fiscal.js)
function armarGuia(f) {
  if (f.regimen !== 'registrado') return { aplica: false, completa: false, listos: 0, total: 0, faltan: [], pasos: [] };
  const { negocio: n, punto: p, cai: k } = f;

  // Cada dato: su nombre, cómo está y, si no está listo, cómo se nombra en «Falta …»
  const dato = (clave, nombre, estado, detalle, falta) => ({ clave, nombre, estado, detalle: detalle || '', falta });
  const delNegocio = (clave, nombre, falta) => dato(clave, nombre, f.faltan.includes(clave) ? 'falta' : 'listo', n[clave], falta);

  // Los códigos 000 y 001 vienen de fábrica: solo un CAI registrado confirma que son los que asignó el SAR
  const codigo = k ? 'listo' : 'confirmar';
  const vencido = k && k.dias < 0;
  const agotado = k && k.restantes <= 0;

  const pasos = [
    { clave: 'negocio', titulo: 'Datos del negocio', datos: [
      delNegocio('razon_social', 'Razón social', 'la razón social'),
      delNegocio('rtn', 'RTN de 14 dígitos', 'el RTN de 14 dígitos'),
      delNegocio('direccion', 'Dirección', 'la dirección'),
      delNegocio('telefono', 'Teléfono', 'el teléfono'),
      delNegocio('correo', 'Correo', 'el correo'),
    ] },
    { clave: 'punto', titulo: 'Establecimiento y punto de emisión', datos: [
      dato('establecimiento', 'Código del establecimiento', codigo, `${p.establecimiento} · ${p.nombre_establecimiento}`, 'confirmar el establecimiento'),
      dato('punto', 'Código del punto de emisión', codigo, `${p.punto} · ${p.nombre_punto}`, 'confirmar el punto de emisión'),
    ] },
    { clave: 'cai', titulo: 'CAI autorizado por el SAR', datos: k ? [
      dato('cai', 'CAI', k.activo ? 'listo' : 'falta', k.activo ? k.cai : `${k.cai} (apagado)`, 'activar el CAI'),
      dato('rango', 'Rango autorizado', agotado ? 'falta' : 'listo', `Del ${k.desde} al ${k.hasta}. ${agotado ? 'Ya no quedan números.' : `Quedan ${k.restantes}.`}`, 'un rango con números disponibles'),
      dato('ultimo_numero', 'Último número usado', 'listo', `${k.ultimo || 'Ninguno'}.${k.proximo ? ` La ${k.ultimo ? 'próxima' : 'primera'} factura es la ${k.proximo}.` : ''}`, 'el último número usado'),
      dato('fecha_limite', 'Fecha límite de emisión', vencido ? 'falta' : 'listo', `${vencido ? 'Venció el' : 'Vence el'} ${fecha(k.fecha_limite)}.`, 'un CAI con fecha límite vigente'),
    ] : [
      dato('cai', 'CAI', 'falta', '', 'el CAI'),
      dato('rango', 'Rango autorizado', 'falta', '', 'el rango autorizado'),
      dato('ultimo_numero', 'Último número usado', 'falta', '', 'el último número usado'),
      dato('fecha_limite', 'Fecha límite de emisión', 'falta', '', 'la fecha límite'),
    ] },
  ].map((paso) => ({ ...paso, listo: paso.datos.every((d) => d.estado === 'listo') }));

  const datos = pasos.flatMap((x) => x.datos);
  const pendientes = datos.filter((d) => d.estado !== 'listo');
  return { aplica: true, completa: pendientes.length === 0, listos: datos.length - pendientes.length, total: datos.length, faltan: pendientes.map((d) => d.falta), pasos };
}

module.exports = { armarGuia };
