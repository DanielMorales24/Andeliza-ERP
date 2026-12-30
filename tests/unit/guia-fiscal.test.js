// La guía de Configuración, Facturación (Fase B1): qué le falta al negocio para dar facturas con CAI.
// Si falla: la dueña ve «completa» y la caja rechaza la factura, o le pide datos que ya cargó.
const { armarGuia } = require('../../utils/guiaFiscal');

const NEGOCIO = { razon_social: 'Comercial de Prueba S. de R. L.', rtn: '08011999000001', direccion: 'Calle 1', telefono: '22220000', correo: 'pruebas@example.com' };
const PUNTO = { establecimiento: '000', nombre_establecimiento: 'Casa matriz', punto: '001', nombre_punto: 'Principal' };
const CAI = { cai: 'ABCDEF-123456-ABCDEF-123456-ABCDEF-12', activo: true, desde: '000-001-01-00000001', hasta: '000-001-01-00000500', restantes: 489, ultimo: '000-001-01-00000011', proximo: '000-001-01-00000012', fecha_limite: '2099-12-31', dias: 400 };
const guia = (cambios = {}) => armarGuia({ regimen: 'registrado', faltan: [], negocio: NEGOCIO, punto: PUNTO, cai: CAI, ...cambios });
const dato = (g, clave) => g.pasos.flatMap((p) => p.datos).find((d) => d.clave === clave);

test('un negocio no registrado no tiene nada que completar', () => {
  expect(guia({ regimen: 'no_registrado', faltan: ['rtn'], cai: null })).toEqual({ aplica: false, completa: false, listos: 0, total: 0, faltan: [], pasos: [] });
});

test('con todo cargado está completa', () => {
  const g = guia();
  expect([g.aplica, g.completa, g.listos, g.total, g.faltan]).toEqual([true, true, 11, 11, []]);
  expect(g.pasos.map((p) => [p.clave, p.listo])).toEqual([['negocio', true], ['punto', true], ['cai', true]]);
  expect(dato(g, 'ultimo_numero').detalle).toBe('000-001-01-00000011. La próxima factura es la 000-001-01-00000012.');
});

test('sin empezar, dice todo lo que falta; el punto de fábrica está por confirmar, no listo', () => {
  const g = guia({ faltan: ['razon_social', 'correo'], negocio: { ...NEGOCIO, razon_social: null, correo: '' }, cai: null });
  expect([g.completa, g.listos]).toEqual([false, 3]);
  expect(g.faltan).toEqual(['la razón social', 'el correo', 'confirmar el establecimiento', 'confirmar el punto de emisión', 'el CAI', 'el rango autorizado', 'el último número usado', 'la fecha límite']);
  expect(dato(g, 'establecimiento').estado).toBe('confirmar');
  expect(dato(g, 'cai').estado).toBe('falta');
});

test('con el CAI cargado y otro dato pendiente, señala exactamente ese', () => {
  const g = guia({ faltan: ['direccion'], negocio: { ...NEGOCIO, direccion: null }, cai: { ...CAI, activo: false } });
  expect(g.faltan).toEqual(['la dirección', 'activar el CAI']);
  expect(dato(g, 'rango').estado).toBe('listo');
});

test('un CAI vencido o agotado ya no sirve: señala la fecha o el rango', () => {
  expect(guia({ cai: { ...CAI, dias: -1 } }).faltan).toEqual(['un CAI con fecha límite vigente']);
  expect(guia({ cai: { ...CAI, dias: 0 } }).completa).toBe(true);     // el último día todavía se factura
  expect(guia({ cai: { ...CAI, restantes: 0, proximo: null } }).faltan).toEqual(['un rango con números disponibles']);
});

test('un CAI sin usar dice por dónde empieza', () => {
  expect(dato(guia({ cai: { ...CAI, ultimo: null, proximo: '000-001-01-00000001' } }), 'ultimo_numero').detalle).toBe('Ninguno. La primera factura es la 000-001-01-00000001.');
});
