// Foco: EXPORTACIÓN CSV (Semana 9). El archivo tiene que abrirse bien en Excel (tildes, comas, comillas) y una
// celda escrita por una persona nunca puede ejecutarse como fórmula en la computadora de quien lo abre.
const Csv = require('../../utils/csv');

describe('celda: escape según RFC 4180', () => {
  test('un texto común queda igual', () => {
    expect(Csv.celda('Camiseta de prueba')).toBe('Camiseta de prueba');
    expect(Csv.celda('Ñandú café')).toBe('Ñandú café');
  });

  test('con coma, comillas o saltos de línea va entre comillas y las comillas se duplican', () => {
    expect(Csv.celda('Pérez, Ana')).toBe('"Pérez, Ana"');
    expect(Csv.celda('Camisa "talla única"')).toBe('"Camisa ""talla única"""');
    expect(Csv.celda('línea 1\nlínea 2')).toBe('"línea 1\nlínea 2"');
    expect(Csv.celda('a\r\nb')).toBe('"a\r\nb"');
  });

  test('null, undefined y números no finitos quedan vacíos', () => {
    expect(Csv.celda(null)).toBe('');
    expect(Csv.celda(undefined)).toBe('');
    expect(Csv.celda(NaN)).toBe('');
    expect(Csv.celda(Infinity)).toBe('');
  });
});

describe('celda: protección contra inyección de fórmulas', () => {
  test.each([
    ['=1+1', "'=1+1"],
    ['+50493330000', "'+50493330000"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1:A9)', "'@SUM(A1:A9)"],
    ['\t=1', "'\t=1"],
  ])('%p se exporta como texto', (entrada, esperado) => {
    expect(Csv.celda(entrada)).toBe(esperado);
  });

  test('un cliente llamado =HYPERLINK(...) queda neutralizado y bien entrecomillado', () => {
    // Preparar
    const nombre = '=HYPERLINK("http://malo.example","clic")';
    // Actuar
    const celda = Csv.celda(nombre);
    // Comprobar: empieza con comilla + apóstrofo, así la hoja de cálculo lo muestra como texto
    expect(celda).toBe('"\'=HYPERLINK(""http://malo.example"",""clic"")"');
  });

  test('un retorno de carro al inicio también se neutraliza', () => {
    expect(Csv.celda('\r=1')).toBe('"\'\r=1"');
  });

  test('los NÚMEROS no se tocan: un margen negativo sigue siendo número', () => {
    expect(Csv.celda(-25.5)).toBe('-25.5');
    expect(Csv.celda(0)).toBe('0');
    expect(Csv.celda(Csv.decimal(-25.5))).toBe('-25.50');
  });
});

describe('decimal: montos con 2 decimales', () => {
  test('formatea con dos decimales', () => {
    expect(Csv.celda(Csv.decimal(1234.5))).toBe('1234.50');
    expect(Csv.celda(Csv.decimal('99.999'))).toBe('100.00');
    expect(Csv.celda(Csv.decimal(0))).toBe('0.00');
  });

  test('nunca escribe -0.00', () => {
    expect(Csv.celda(Csv.decimal(-0.001))).toBe('0.00');
  });

  test('lo que no es número queda vacío', () => {
    expect(Csv.decimal(null)).toBe('');
    expect(Csv.decimal(undefined)).toBe('');
    expect(Csv.decimal('')).toBe('');
    expect(Csv.decimal('abc')).toBe('');
  });

  test('un Numero con texto que no es numérico se trata como texto (y se neutraliza)', () => {
    expect(Csv.celda(new Csv.Numero('=1+1'))).toBe("'=1+1");
  });
});

describe('generar: el archivo completo', () => {
  const contenido = Csv.generar(['Cliente', 'Total (L)'], [['Ana, la de enfrente', Csv.decimal(150)], ['=1+1', Csv.decimal(-10)]]);

  test('empieza con el BOM de UTF-8 (Excel lee bien las tildes)', () => {
    expect(contenido.charCodeAt(0)).toBe(0xFEFF);
    expect(contenido.startsWith(Csv.BOM)).toBe(true);
  });

  test('cada línea termina en CRLF, incluida la última', () => {
    expect(contenido.slice(1)).toBe('Cliente,Total (L)\r\n"Ana, la de enfrente",150.00\r\n\'=1+1,-10.00\r\n');
  });

  test('sin filas, solo el encabezado', () => {
    expect(Csv.generar(['A', 'B'], [])).toBe(`${Csv.BOM}A,B\r\n`);
  });
});
