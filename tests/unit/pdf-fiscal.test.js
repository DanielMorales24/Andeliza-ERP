// Lo que imprime la factura fiscal (Fase B1, arts. 10 y 11 del Acuerdo 481-2017). Se lee el PDF generado.
// Cada prueba dice qué se rompe si falla.
const Pdf = require('../../services/pdfService');
const { enLetras } = require('../../utils/letras');
const { textoDe, lineasDe } = require('../soporte/pdf');

const factura = (cambios = {}) => ({
  tipo: 'fiscal', color: '#1e40af', logo: null, numero: '001-001-01-00000042', fecha: new Date('2026-12-30T18:00:00Z'), estado: 'C',
  negocio: { nombre: 'Nombre de Hoy', rtn: '1', direccion: 'Dirección de hoy' },
  cliente: { nombre: 'Escuela', rtn: '08011999000004' },
  items: [{ nombre: 'Camiseta', cantidad: 1, precio: 200, importe: 200 }, { nombre: 'Libro', cantidad: 1, precio: 100, importe: 100 }],
  subtotal: 300, impuesto: 30, total: 330,
  impuestos: [
    { clave: 'gravado_isv_general', nombre: 'Gravado, tasa general', tipo: 'gravado', tasa: 0.15, base: 200, monto: 30 },
    { clave: 'exento', nombre: 'Exento', tipo: 'exento', tasa: 0, base: 100, monto: 0 },
  ],
  fiscal: {
    cai: 'AAAAAA-BBBBBB', rangoInicio: '001-001-01-00000001', rangoFin: '001-001-01-00000500', fechaLimite: '2027-12-31', pieLegal: 'Gracias', exoneracion: null,
    emisor: {
      razon_social: 'Comercial Ejemplo, S. de R. L.', nombre_comercial: 'Tienda Ejemplo', rtn: '08011999000001', telefono: '22220000', correo: 'a@example.com',
      direccion_casa_matriz: 'Colonia Uno', establecimiento: { codigo: '001', nombre: 'Sucursal Centro', direccion: 'Barrio El Centro' }, punto_emision: { codigo: '001', nombre: 'Caja 1' },
    },
  },
  ...cambios,
});
const leer = async (d) => textoDe(await Pdf.generar(d));

describe('la factura fiscal', () => {
  // Si falla: el SAR puede desconocer la factura porque no dice quién la emitió o con qué autorización.
  test('dice quién la emitió, desde dónde y con qué autorización, como era el día de la venta', async () => {
    const t = await leer(factura());
    for (const x of ['Tienda Ejemplo', 'Comercial Ejemplo, S. de R. L.', 'RTN: 08011999000001', 'Casa matriz: Colonia Uno', 'Sucursal Centro: Barrio El Centro',
      'No. 001-001-01-00000042', 'CAI: AAAAAA-BBBBBB', 'Rango autorizado: 001-001-01-00000001 al 001-001-01-00000500', 'Fecha límite de emisión: 31/12/2027',
      'Original: Cliente. Copia: Obligado tributario emisor.']) expect(t).toContain(x);
    expect(t).not.toMatch(/de Hoy|de hoy/);   // los datos actuales del negocio no entran en una factura ya emitida
  });

  // Si falla: la factura no separa lo gravado de lo exento, que es lo que pide el art. 11.
  test('separa los importes por tipo y el ISV por tasa', async () => {
    const t = await leer(factura());
    expect(t).toMatch(/Importe exento\nL 100\.00\n/);
    expect(t).toMatch(/Importe gravado 15 %\nL 200\.00\n/);
    expect(t).toMatch(/ISV 15 %\nL 30\.00\n/);
    expect(t).not.toMatch(/Subtotal/);
    expect(t).not.toMatch(/exonerado/i);
  });

  // Si falla: la venta exonerada no se puede respaldar ante el SAR.
  test('una venta exonerada imprime los números que la respaldan', async () => {
    const t = await leer(factura({
      impuesto: 0, total: 300, impuestos: [{ clave: 'exonerado', nombre: 'Exonerado', tipo: 'exonerado', tasa: 0, base: 300, monto: 0 }],
      fiscal: { ...factura().fiscal, exoneracion: { orden_compra: 'OCE-15', registro_sag: 'SAG-7' } },
    }));
    expect(t).toMatch(/Importe exonerado\nL 300\.00\n/);
    expect(t).toContain('Orden de compra exenta: OCE-15');
    expect(t).toContain('Registro de la SAG: SAG-7');
    expect(t).not.toContain('Constancia');
  });

  // Si falla: con una venta larga, el total se imprimiría lejos de su desglose o fuera del papel.
  test('el total va justo debajo de su desglose, tenga la venta los productos que tenga', async () => {
    const it = factura().items[0];
    for (let n = 15; n <= 30; n++) {
      const lineas = lineasDe(await Pdf.generar(factura({ items: Array.from({ length: n }, () => it) })));
      const altura = (texto) => lineas.find((l) => l.texto === texto).altura;
      const distancia = altura('ISV 15 %') - altura('TOTAL');
      expect({ n, cerca: distancia > 0 && distancia < 40 }).toEqual({ n, cerca: true });
    }
  });

  // Si falla: el total en letras saldría antes de que el contador apruebe el formato, o no saldría al encenderlo.
  test('el total en letras solo se imprime si se enciende', async () => {
    expect(await leer(factura())).not.toMatch(/LEMPIRAS/);
    expect(await leer(factura({ totalEnLetras: enLetras(330) }))).toContain('Son: TRESCIENTOS TREINTA LEMPIRAS CON 00/100');
  });
});

// Si falla: un comprobante interno se podría confundir con una factura.
test('el comprobante interno no lleva CAI, ejemplares ni desglose fiscal', async () => {
  const t = await leer(factura({ tipo: 'interno', numero: 'INT-000007', fiscal: null }));
  expect(t).toContain('Nombre de Hoy');
  expect(t).toMatch(/Subtotal\nL 300\.00\nISV 15 %\nL 30\.00\n/);
  expect(t).not.toMatch(/CAI|Original: Cliente|Importe exento/);
});

// Si falla: el monto en letras diría otra cantidad que el monto en números.
test.each([
  [0.5, 'CERO LEMPIRAS CON 50/100'], [1, 'UN LEMPIRA CON 00/100'], [16, 'DIECISÉIS LEMPIRAS CON 00/100'], [21, 'VEINTIÚN LEMPIRAS CON 00/100'],
  [31, 'TREINTA Y UN LEMPIRAS CON 00/100'], [100, 'CIEN LEMPIRAS CON 00/100'], [101.01, 'CIENTO UN LEMPIRAS CON 01/100'], [555, 'QUINIENTOS CINCUENTA Y CINCO LEMPIRAS CON 00/100'],
  [1000, 'MIL LEMPIRAS CON 00/100'], [1138.5, 'MIL CIENTO TREINTA Y OCHO LEMPIRAS CON 50/100'], [21000, 'VEINTIÚN MIL LEMPIRAS CON 00/100'],
  [101999.99, 'CIENTO UN MIL NOVECIENTOS NOVENTA Y NUEVE LEMPIRAS CON 99/100'], [1000000, 'UN MILLÓN DE LEMPIRAS CON 00/100'],
  [2000001, 'DOS MILLONES UN LEMPIRAS CON 00/100'], [21500700, 'VEINTIÚN MILLONES QUINIENTOS MIL SETECIENTOS LEMPIRAS CON 00/100'],
])('%s en letras', (n, texto) => { expect(enLetras(n)).toBe(texto); });
