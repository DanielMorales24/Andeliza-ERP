const db = require('../db');
const { ErrorValidacion } = require('../utils/validar');
const { totalesDeVenta } = require('../utils/totales');
const { permiteDecimales } = require('../utils/unidades');
const { zonaHoraria, dinero } = require('../utils/formato');
const Impuestos = require('./impuestos');
const Fiscal = require('./fiscal');

// Una venta completa con cliente, vendedor y líneas (para el PDF y el resumen del POS)
async function obtener(id) {
  const { rows } = await db.query(
    `SELECT v.id, v.numero_factura, v.tipo_documento, v.estado, v.subtotal, v.impuesto, v.total,
            v.creado_en, v.usuario_id, v.cliente_id, v.fecha_vencimiento, v.metodo_pago,
            v.anulada, v.anulada_en, v.motivo_anulacion, v.precios_incluyen_isv, ua.nombre AS anulada_por_nombre,
            c.nombre AS cliente_nombre, c.rtn AS cliente_rtn, c.telefono AS cliente_telefono,
            c.direccion AS cliente_direccion, c.correo AS cliente_correo,
            u.nombre AS vendedor
       FROM ventas v
       LEFT JOIN clientes c ON c.id = v.cliente_id
       LEFT JOIN usuarios u ON u.id = v.usuario_id
       LEFT JOIN usuarios ua ON ua.id = v.anulada_por
      WHERE v.id = $1`, [id]
  );
  if (!rows[0]) return null;

  const items = (await db.query(
    `SELECT d.id, d.producto_id, d.variante_id, d.cantidad, d.precio_unitario, d.subtotal,
            p.nombre, p.sku, p.unidad, p.es_compuesto, vp.nombre_variante, vp.sku AS sku_variante
       FROM detalle_venta d
       JOIN productos p ON p.id = d.producto_id
       LEFT JOIN variantes_producto vp ON vp.id = d.variante_id
      WHERE d.venta_id = $1 ORDER BY d.id`, [id]
  )).rows;

  // El desglose por tasa, como quedó al cobrar
  const impuestos = (await db.query(
    `SELECT i.clave, i.nombre, i.tipo, vi.tasa, vi.base, vi.monto
       FROM venta_impuestos vi JOIN impuestos i ON i.id = vi.impuesto_id WHERE vi.venta_id = $1 ORDER BY i.orden`, [id]
  )).rows;

  return { ...rows[0], items, impuestos };
}

async function idPorClave(clave) {
  const { rows } = await db.query('SELECT id FROM ventas WHERE clave_cliente = $1', [clave]);
  return rows[0] ? rows[0].id : null;
}

// Cobra una venta. Los precios y totales los calcula el servidor con lo que hay en la base,
// nunca con lo que diga el navegador.
//   items: [{ producto_id, variante_id|null, cantidad }]  (ya validados y sin repetidos)
//   clave: identificador del cobro; si se repite devuelve la venta que ya existe
//   tipo: 'fiscal' o 'interno'; sin él, fiscal si hay un CAI activo
//   exoneracion: { orden_compra, constancia, registro_sag } si el comprador está exonerado del ISV
//   totalVisto: el total que mostraba la pantalla; si ya no es el que corresponde, no se cobra
async function crear({ clienteId, usuarioId, items, pendiente, clave, fechaVencimiento, metodoPago = null, tipo = null, exoneracion = null, totalVisto = null }) {
  if (clave) {
    const existente = await idPorClave(clave);
    if (existente) return { venta: await obtener(existente), repetida: true };
  }

  const ids = [...new Set(items.map((i) => i.producto_id))];
  const { rows } = await db.query(
    'SELECT id, nombre, precio_venta, impuesto_id, unidad, activo FROM productos WHERE id = ANY($1::bigint[])', [ids]
  );
  const porId = new Map(rows.map((r) => [r.id, r]));

  for (const item of items) {
    const p = porId.get(item.producto_id);
    if (!p) throw new ErrorValidacion('Un producto del carrito ya no existe. Actualiza la página e inténtalo de nuevo.');
    if (!p.activo) throw new ErrorValidacion(`"${p.nombre}" está inactivo y no se puede vender.`);
    if (!permiteDecimales(p.unidad) && !Number.isInteger(item.cantidad)) {
      throw new ErrorValidacion(`La cantidad de "${p.nombre}" debe ser un número entero.`);
    }
  }

  if (clienteId) {
    const { rows: c } = await db.query('SELECT nombre, activo FROM clientes WHERE id = $1', [clienteId]);
    if (!c[0]) throw new ErrorValidacion('El cliente elegido ya no existe. Quítalo o elige otro.');
    if (!c[0].activo) throw new ErrorValidacion(`El cliente "${c[0].nombre}" está inactivo. Actívalo o elige otro.`);
  }

  const lineas = items.map((i) => ({
    producto_id: i.producto_id,
    variante_id: i.variante_id,
    cantidad: i.cantidad,
    precio_unitario: Number(porId.get(i.producto_id).precio_venta),
  }));
  const tipoDocumento = tipo || await tipoPorDefecto();
  const t = totalesDeVenta(
    lineas.map((l) => ({ precio: l.precio_unitario, cantidad: l.cantidad, impuestoId: porId.get(l.producto_id).impuesto_id })),
    await Impuestos.reglas(), { interna: tipoDocumento === 'interno', exonerada: Boolean(exoneracion) }
  );
  if (totalVisto !== null && totalVisto !== t.total) {
    throw new ErrorValidacion(`El total cambió mientras la pantalla estaba abierta: ahora es ${dinero(t.total)}. Revisa la venta y vuelve a cobrar.`);
  }

  try {
    const resultado = await db.transaccion(async (cx) => {
      const r = await cx.query(
        'SELECT crear_venta($1, $2, $3::jsonb, $4, $5, $6, NULL, $7, $8, $9::jsonb) AS resultado',
        [clienteId, usuarioId, JSON.stringify(lineas), t.subtotal, t.impuesto, t.total, pendiente ? 'P' : 'C', pendiente ? null : metodoPago,
         JSON.stringify({ tipo_documento: tipoDocumento, ...(exoneracion ? { exoneracion } : {}) })]
      );
      const v = r.rows[0].resultado;
      if (clave) await cx.query('UPDATE ventas SET clave_cliente = $1 WHERE id = $2', [clave, v.venta_id]);
      // Venta a crédito: el vencimiento queda en la factura (si no se pone, se asume el plazo normal del negocio)
      if (pendiente && fechaVencimiento) await cx.query('UPDATE ventas SET fecha_vencimiento = $1::date WHERE id = $2', [fechaVencimiento, v.venta_id]);
      return v;
    });
    return { venta: await obtener(resultado.venta_id), repetida: false };
  } catch (err) {
    // Dos cobros con la misma clave a la vez: gana uno, el otro devuelve esa misma venta
    if (clave && err.code === '23505' && /clave_cliente/.test(err.constraint || '')) {
      const existente = await idPorClave(clave);
      if (existente) return { venta: await obtener(existente), repetida: true };
    }
    throw err;
  }
}

const tipoPorDefecto = async () => ((await Fiscal.modoFacturacion()).modo === 'sar' ? 'fiscal' : 'interno');

// Arma una cotización con los precios de hoy. No toca stock ni números de factura.
async function cotizar({ clienteId, items, tipo = null }) {
  const ids = [...new Set(items.map((i) => i.producto_id))];
  const { rows } = await db.query(
    'SELECT id, nombre, sku, precio_venta, impuesto_id, unidad, es_compuesto, activo FROM productos WHERE id = ANY($1::bigint[])', [ids]
  );
  const porId = new Map(rows.map((r) => [r.id, r]));

  const idsVariantes = items.map((i) => i.variante_id).filter(Boolean);
  const variantes = idsVariantes.length
    ? (await db.query(
      'SELECT id, producto_id, nombre_variante, sku FROM variantes_producto WHERE id = ANY($1::bigint[])', [idsVariantes]
    )).rows
    : [];
  const variantePorId = new Map(variantes.map((v) => [v.id, v]));

  const lineas = items.map((i) => {
    const p = porId.get(i.producto_id);
    if (!p) throw new ErrorValidacion('Un producto del carrito ya no existe. Actualiza la página e inténtalo de nuevo.');
    if (!p.activo) throw new ErrorValidacion(`"${p.nombre}" está inactivo y no se puede cotizar.`);
    let v = null;
    if (i.variante_id) {
      v = variantePorId.get(i.variante_id);
      if (!v || v.producto_id !== p.id) throw new ErrorValidacion(`La variante elegida de "${p.nombre}" ya no existe.`);
    }
    return {
      nombre: p.nombre, detalle: v ? v.nombre_variante : '', sku: v && v.sku ? v.sku : p.sku,
      esKit: p.es_compuesto, cantidad: i.cantidad, precio: Number(p.precio_venta), impuestoId: p.impuesto_id,
    };
  });

  let cliente = null;
  if (clienteId) {
    const { rows: c } = await db.query('SELECT nombre, rtn, telefono, direccion, correo FROM clientes WHERE id = $1', [clienteId]);
    if (!c[0]) throw new ErrorValidacion('El cliente elegido ya no existe.');
    cliente = c[0];
  }

  const reglas = await Impuestos.reglas();
  const t = totalesDeVenta(lineas, reglas, { interna: (tipo || await tipoPorDefecto()) === 'interno' });
  return {
    cliente,
    items: lineas.map((l, i) => ({ ...l, precio: t.precios[i], importe: t.importes[i] })),
    subtotal: t.subtotal, impuesto: t.impuesto, total: t.total, impuestos: t.impuestos, incluido: reglas.incluidos,
  };
}

// ---------- Historial ----------
const SIN_ACENTOS = (col) => `translate(lower(${col}), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')`;

// filtros: { desde, hasta (YYYY-MM-DD, inclusivos, hora del negocio), tipo, estado, q, offset, limite }
async function listar(filtros) {
  const { desde, hasta, tipo, estado, q, offset = 0, limite = 50, soloUsuarioId = null } = filtros;
  const params = [];
  const cond = [];
  const param = (valor) => { params.push(valor); return '$' + params.length; };
  // La zona horaria solo se manda si hay fechas: un parámetro que el SQL no usa lo rechaza Postgres
  let zonaParam = null;
  const zona = () => zonaParam || (zonaParam = param(zonaHoraria()));

  if (desde) cond.push(`v.creado_en >= ((${param(desde)}::date)::timestamp AT TIME ZONE ${zona()})`);
  if (hasta) cond.push(`v.creado_en < (((${param(hasta)}::date + 1))::timestamp AT TIME ZONE ${zona()})`);
  if (soloUsuarioId) cond.push(`v.usuario_id = ${param(soloUsuarioId)}`);   // quien solo ve lo propio
  if (tipo) cond.push(`v.tipo_documento = ${param(tipo)}`);
  // Una factura anulada conserva su estado de pago de ese momento, pero ya no cuenta como pagada ni pendiente
  if (estado === 'A') cond.push('v.anulada');
  else if (estado) cond.push(`v.estado = ${param(estado)} AND NOT v.anulada`);
  if (q) {
    const patron = param('%' + q.replace(/[\\%_]/g, '\\$&') + '%');
    cond.push(`(${SIN_ACENTOS('v.numero_factura')} LIKE ${patron} ESCAPE '\\'
             OR ${SIN_ACENTOS("COALESCE(c.nombre, 'Consumidor Final')")} LIKE ${patron} ESCAPE '\\')`);
  }
  const donde = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
  const desdeSql = `FROM ventas v LEFT JOIN clientes c ON c.id = v.cliente_id LEFT JOIN usuarios u ON u.id = v.usuario_id ${donde}`;

  const resumen = (await db.query(
    `SELECT COUNT(*) AS cantidad, COALESCE(SUM(v.total) FILTER (WHERE NOT v.anulada), 0) AS suma,
            COALESCE(SUM(v.total) FILTER (WHERE v.estado = 'P' AND NOT v.anulada), 0) AS pendiente,
            COUNT(*) FILTER (WHERE v.anulada) AS anuladas ${desdeSql}`, params
  )).rows[0];

  const filas = (await db.query(
    `SELECT v.id, v.numero_factura, v.tipo_documento, v.estado, v.subtotal, v.impuesto, v.total, v.creado_en, v.fecha_vencimiento,
            v.metodo_pago, v.anulada, v.anulada_en, v.motivo_anulacion,
            EXISTS (SELECT 1 FROM partidas p WHERE p.origen_tipo = 'venta' AND p.origen_id = v.id) AS tiene_partida,
            EXISTS (SELECT 1 FROM abonos_clientes a WHERE a.venta_id = v.id AND NOT a.anulado) AS tiene_abonos,
            CASE WHEN v.estado = 'P' AND NOT v.anulada
                 THEN ROUND(v.total - COALESCE((SELECT SUM(a.monto) FROM abonos_clientes a WHERE a.venta_id = v.id AND NOT a.anulado), 0), 2)
                 ELSE 0 END AS saldo,
            COALESCE(c.nombre, 'Consumidor Final') AS cliente, u.nombre AS vendedor
       ${desdeSql}
      ORDER BY v.creado_en DESC, v.id DESC
      LIMIT ${Number(limite) + 1} OFFSET ${Number(offset)}`, params
  )).rows;

  const hayMas = filas.length > limite;
  return { filas: hayMas ? filas.slice(0, limite) : filas, hayMas, resumen };
}

// Cobra el saldo que falta de una factura pendiente con el método que diga quien cobra.
// Con la contabilidad iniciada registra un abono (el efectivo entra a Caja; tarjeta, transferencia
// y cheque, a Bancos) y baja Cuentas por cobrar; si no, solo cambia el estado. En los dos casos
// guarda el método en la venta si todavía no tenía uno (era una venta al crédito).
// Devuelve 'pagada', 'ya_estaba_pagada', 'anulada' o null si no existe.
async function marcarPagada(id, usuarioId, metodo = 'efectivo') {
  const inicio = (await db.query('SELECT contabilidad_inicio FROM configuracion_negocio WHERE id = 1')).rows[0];
  if (inicio && inicio.contabilidad_inicio) {
    const v = (await db.query('SELECT estado, anulada FROM ventas WHERE id = $1', [id])).rows[0];
    if (!v) return null;
    if (v.anulada) return 'anulada';
    if (v.estado === 'C') return 'ya_estaba_pagada';
    const cuenta = (await db.query('SELECT cuenta_metodo_pago($1) AS clave', [metodo])).rows[0].clave;
    try {
      const saldo = (await db.query("SELECT saldo FROM v_cxc WHERE origen = 'venta' AND doc_id = $1", [id])).rows[0];
      if (!saldo) {   // entre las dos lecturas otra persona la cobró o la anuló
        const w = (await db.query('SELECT anulada FROM ventas WHERE id = $1', [id])).rows[0];
        return w && w.anulada ? 'anulada' : 'ya_estaba_pagada';
      }
      await db.query('SELECT registrar_abono_cliente($1, NULL, $2, NULL, $3, $4, $5)', [id, saldo.saldo, cuenta, 'Cobro registrado desde Facturas', usuarioId || null]);
      await db.query('UPDATE ventas SET metodo_pago = $2 WHERE id = $1 AND metodo_pago IS NULL', [id, metodo]);
      return 'pagada';
    } catch (err) {
      if (err.code === 'P0001' && /ya está pagada/.test(err.message)) return 'ya_estaba_pagada'; // otra persona la cobró justo antes
      if (err.code === 'P0001' && /está anulada/.test(err.message)) return 'anulada';              // otra persona la anuló justo antes
      throw err;
    }
  }
  const { rowCount } = await db.query(
    "UPDATE ventas SET estado = 'C', metodo_pago = COALESCE(metodo_pago, $2) WHERE id = $1 AND estado = 'P' AND NOT anulada", [id, metodo]
  );
  if (rowCount > 0) return 'pagada';
  const { rows } = await db.query('SELECT estado, anulada FROM ventas WHERE id = $1', [id]);
  if (!rows[0]) return null;
  return rows[0].anulada ? 'anulada' : 'ya_estaba_pagada';
}

// Anula una factura sin borrar nada: la función de la base devuelve el stock, revierte el asiento
// con su contrapartida exacta y deja la constancia en la bitácora. Los errores de negocio llegan
// como P0001 con un mensaje para la persona.
async function anular(id, usuarioId, motivo, ip) {
  const { rows } = await db.query('SELECT anular_venta($1, $2, $3, $4) AS r', [id, usuarioId, motivo, ip || null]);
  return rows[0].r;
}

module.exports = { obtener, crear, cotizar, listar, marcarPagada, anular, idPorClave };
