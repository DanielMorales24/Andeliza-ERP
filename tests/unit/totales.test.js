// Foco: DINERO. El servidor recalcula cada venta con utils/totales.js, el mismo archivo que usa la caja; un
// centavo de diferencia con lo que calcula la base o con lo que vio el cliente en pantalla es un descuadre.
const { calcularTotales, importeLinea } = require('../../utils/totales');

const GENERAL = { impuestoId: 1, tasa: 0.15 };
const ESPECIAL = { impuestoId: 2, tasa: 0.18 };
const EXENTO = { impuestoId: 3, tasa: 0 };
const linea = (precio, cantidad = 1, impuesto = GENERAL) => ({ precio, cantidad, ...impuesto });

describe('calcularTotales: impuesto aparte', () => {
  test('una línea de L 100 con ISV 15 % da subtotal 100, impuesto 15 y total 115', () => {
    // Preparar
    const lineas = [linea(100)];
    // Actuar
    const t = calcularTotales(lineas);
    // Comprobar
    expect(t).toEqual({ subtotal: 100, impuesto: 15, total: 115, importes: [100], precios: [100], impuestos: [{ impuestoId: 1, tasa: 0.15, base: 100, monto: 15 }] });
  });

  test('suma varias líneas y redondea el impuesto a 2 decimales (mitad hacia arriba)', () => {
    const t = calcularTotales([linea(33.33, 3), linea(0.05)]);
    expect(t.importes).toEqual([99.99, 0.05]);
    expect(t.subtotal).toBe(100.04);
    expect(t.impuesto).toBe(15.01);          // 15.006 → 15.01
    expect(t.total).toBe(115.05);
  });

  test('el total siempre es subtotal + impuesto, exacto al centavo', () => {
    const casos = [[19.99, 7], [0.01, 1], [1234.56, 3], [5.55, 0.5]];
    for (const [precio, cantidad] of casos) {
      const t = calcularTotales([linea(precio, cantidad), linea(precio, cantidad, ESPECIAL)]);
      expect(Math.round((t.subtotal + t.impuesto) * 100)).toBe(Math.round(t.total * 100));
    }
  });

  // Si falla: se cobrarían centavos de más por redondear línea por línea.
  test('redondea una vez por tasa, no por línea, y separa cada tasa', () => {
    const t = calcularTotales([linea(0.10), linea(0.10), linea(0.10), linea(50, 1, ESPECIAL), linea(200, 1, EXENTO)]);
    expect(t.impuestos).toEqual([
      { impuestoId: 1, tasa: 0.15, base: 0.30, monto: 0.05 }, { impuestoId: 2, tasa: 0.18, base: 50, monto: 9 }, { impuestoId: 3, tasa: 0, base: 200, monto: 0 },
    ]);
    expect(t.total).toBe(259.35);
  });
});

describe('calcularTotales: precios con el impuesto incluido', () => {
  test('L 115 con ISV incluido se separa en 100 de subtotal y 15 de impuesto', () => {
    expect(calcularTotales([linea(115)], { incluido: true })).toMatchObject({ subtotal: 100, impuesto: 15, total: 115 });
  });

  test('L 100 con ISV incluido: 86.96 + 13.04 (el total no cambia)', () => {
    expect(calcularTotales([linea(100)], { incluido: true })).toMatchObject({ subtotal: 86.96, impuesto: 13.04, total: 100 });
  });
});

describe('calcularTotales: ventas que no cobran ISV', () => {
  test('la interna sin ISV conserva el impuesto del producto con tasa 0', () => {
    expect(calcularTotales([linea(100)], { cobrarISV: false })).toMatchObject({ total: 100, impuestos: [{ impuestoId: 1, tasa: 0, base: 100, monto: 0 }] });
  });

  test('si los precios incluyen ISV, se le quita al precio de cada unidad', () => {
    expect(calcularTotales([linea(99.99, 3)], { incluido: true, cobrarISV: false })).toMatchObject({ precios: [86.95], importes: [260.85], total: 260.85 });
  });

  test('al comprador exonerado, lo gravado le sale como exonerado y lo exento sigue exento', () => {
    const t = calcularTotales([linea(100), linea(200, 1, EXENTO)], { cobrarISV: false, exoneradoId: 9 });
    expect(t.impuestos).toEqual([{ impuestoId: 9, tasa: 0, base: 100, monto: 0 }, { impuestoId: 3, tasa: 0, base: 200, monto: 0 }]);
  });
});

describe('importeLinea', () => {
  test('cantidades con decimales se redondean al centavo, sin errores de coma flotante', () => {
    expect(importeLinea(0.1, 3)).toBe(30);       // 0.30 en centavos, no 30.000000000000004
    expect(importeLinea(2.675, 1)).toBe(268);    // 2.675 se toma como 2.68 (centavos exactos)
    expect(importeLinea(10, 0.25)).toBe(250);
  });
});
