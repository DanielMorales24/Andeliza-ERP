// Los totales de una venta (Fase B1). UN solo archivo para la caja (que los muestra en vivo) y para el servidor
// (utils/totales.js): si fueran dos copias, un día darían centavos distintos. La base vuelve a calcular y
// rechaza la venta si no coincide (db/funciones/12_impuestos.sql, desglosar_venta).
//
// Todo se calcula con enteros (centavos) para que coincida exactamente con ROUND() de PostgreSQL.
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Totales = fabrica();
}(typeof self !== 'undefined' ? self : this, function () {
  function centavos(n) { return Math.round(Number(n) * 100 + 1e-9); }
  function aMonto(c) { return Number((c / 100).toFixed(2)); }
  const tasaEnDiezmilesimas = function (tasa) { return Math.round(Number(tasa || 0) * 10000); };   // 0.15 -> 1500

  // Un importe que ya trae el ISV, sin él: importe / (1 + tasa), mitad hacia arriba
  function sinISV(c, bps) {
    const d = 10000 + bps;
    return Math.floor((2 * c * 10000 + d) / (2 * d));
  }

  // Importe de una línea en centavos: precio x cantidad, redondeado a 2 decimales (mitad hacia arriba)
  function importeLinea(precio, cantidad) {
    return Math.floor((centavos(precio) * centavos(cantidad) + 50) / 100);
  }

  // lineas:   [{ precio, cantidad, impuestoId, tasa }]   (tasa 0.15; 0 si el producto no es gravado)
  // opciones: incluido      los precios ya traen el ISV
  //           cobrarISV     false: interna sin ISV o comprador exonerado. Si el precio lo incluía, se le quita
  //           exoneradoId   el impuesto con que quedan las líneas gravadas de un comprador exonerado
  // El ISV se redondea una vez por impuesto, sobre la suma de sus líneas, no línea por línea.
  function calcularTotales(lineas, opciones) {
    const o = Object.assign({ incluido: false, cobrarISV: true, exoneradoId: null }, opciones);
    const grupos = new Map();
    const precios = [];
    const importes = [];
    lineas.forEach(function (l) {
      let bps = tasaEnDiezmilesimas(l.tasa);
      let precio = centavos(l.precio);
      let impuestoId = l.impuestoId;
      if (bps > 0 && !o.cobrarISV) {
        if (o.incluido) precio = sinISV(precio, bps);
        bps = 0;
        impuestoId = o.exoneradoId || impuestoId;
      }
      const importe = Math.floor((precio * centavos(l.cantidad) + 50) / 100);
      precios.push(precio);
      importes.push(importe);
      const g = grupos.get(impuestoId) || { impuestoId: impuestoId, bps: bps, suma: 0 };
      g.suma += importe;
      grupos.set(impuestoId, g);
    });

    let subtotal = 0;
    let impuesto = 0;
    const impuestos = Array.from(grupos.values()).map(function (g) {
      const base = o.incluido ? sinISV(g.suma, g.bps) : g.suma;
      const monto = o.incluido ? g.suma - base : Math.floor((g.suma * g.bps + 5000) / 10000);
      subtotal += base;
      impuesto += monto;
      return { impuestoId: g.impuestoId, tasa: g.bps / 10000, base: aMonto(base), monto: aMonto(monto) };
    });
    return {
      subtotal: aMonto(subtotal), impuesto: aMonto(impuesto), total: aMonto(subtotal + impuesto),
      importes: importes.map(aMonto), precios: precios.map(aMonto), impuestos: impuestos,
    };
  }

  // Los totales de una venta con las reglas del negocio (models/impuestos.js). lineas: [{ precio, cantidad,
  // impuestoId }]. La factura fiscal siempre cobra ISV; la interna, si el negocio lo eligió (ADR 014).
  function totalesDeVenta(lineas, reglas, venta) {
    const porId = {};
    reglas.impuestos.forEach(function (i) { porId[i.id] = i; });
    const exonerado = reglas.impuestos.find(function (i) { return i.tipo === 'exonerado'; });
    const t = calcularTotales(
      lineas.map(function (l) { return Object.assign({}, l, { tasa: (porId[l.impuestoId] || {}).tasa || 0 }); }),
      {
        incluido: reglas.incluidos,
        cobrarISV: !venta.exonerada && (!venta.interna || reglas.enInternas === 'incluir'),
        exoneradoId: venta.exonerada && exonerado ? exonerado.id : null,
      }
    );
    t.impuestos.forEach(function (i) { i.nombre = (porId[i.impuestoId] || {}).nombre || ''; });
    return t;
  }

  return { calcularTotales: calcularTotales, totalesDeVenta: totalesDeVenta, importeLinea: importeLinea };
}));
