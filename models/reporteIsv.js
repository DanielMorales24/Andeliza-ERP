// Reporte mensual de ISV (Fase B1, ADR 016): lo que se cobró, lo que se puede descontar y lo que se debe al SAR.
// Qué documento cuenta en qué mes y el cuadre con el libro viven en la base: db/funciones/62_reporte_isv.sql.
const db = require('../db');
const V = require('../utils/validar');
const Csv = require('../utils/csv');
const { r2 } = require('./contabilidad');

const NO_APLICA = 'El reporte de ISV no aplica: el negocio no está registrado como contribuyente del ISV.';

// Un negocio no registrado no declara ISV. Si lo estuvo, sus meses anteriores se pueden consultar.
async function aplica() {
  const { rows } = await db.query(
    `SELECT n.regimen_fiscal = 'registrado' OR EXISTS (SELECT 1 FROM venta_impuestos WHERE monto > 0)
            OR EXISTS (SELECT 1 FROM compras WHERE acredita_isv) AS aplica
       FROM configuracion_negocio n WHERE n.id = 1`
  );
  return rows[0].aplica;
}

// Los meses que se pueden pedir: del actual hacia atrás, hasta el primero con ventas o compras (tres años, máximo)
async function meses() {
  const { rows } = await db.query(
    `SELECT to_char(m, 'YYYY-MM') AS mes
       FROM (SELECT date_trunc('month', hoy_negocio()::timestamp) AS actual,
                    LEAST((SELECT MIN(fecha_local(creado_en)) FROM ventas), (SELECT MIN(fecha) FROM compras), hoy_negocio()) AS primero) x,
            generate_series(GREATEST(date_trunc('month', primero::timestamp), actual - interval '35 months'), actual, interval '1 month') m
      ORDER BY 1 DESC`
  );
  return rows.map((r) => r.mes);
}

// Sin mes, el último cerrado: es el que toca declarar
const mesAnterior = (hoy) => new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);

function leerMes(valor, hoy) {
  const mes = V.texto(valor) || mesAnterior(hoy);
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(mes)) throw new V.ErrorValidacion('El mes no es válido.');
  if (mes > hoy.slice(0, 7)) throw new V.ErrorValidacion('El mes no puede ser posterior al actual.');
  return mes;
}

// '2026-12' -> ['2026-12-01', '2026-12-31']
function limites(mes) {
  const [anio, numero] = mes.split('-').map(Number);
  return [`${mes}-01`, new Date(Date.UTC(anio, numero, 0)).toISOString().slice(0, 10)];
}

async function reporte(mes) {
  const p = limites(mes);
  const [porTasa, internas, cuadre, inicio] = await Promise.all([
    db.query(
      `SELECT d.lado, COALESCE(i.clave, 'sin_indicar') AS clave, COALESCE(i.nombre, 'Sin impuesto indicado') AS nombre, d.tasa,
              SUM(d.base) AS base, SUM(d.isv) AS isv
         FROM isv_documentos($1::date, $2::date) d LEFT JOIN impuestos i ON i.id = d.impuesto_id
        WHERE NOT d.sin_isv
        GROUP BY d.lado, i.id, d.tasa ORDER BY i.orden NULLS LAST, d.tasa DESC`, p),
    // Las internas con algo gravado que no cobraron ISV. Una que se anuló en el mismo mes no se informa.
    db.query(
      `SELECT COUNT(*) AS cantidad, COALESCE(SUM(total), 0) AS total
         FROM (SELECT SUM(base + isv) AS total FROM isv_documentos($1::date, $2::date)
                WHERE sin_isv GROUP BY documento_id HAVING NOT bool_or(anulacion)) x`, p),
    db.query('SELECT * FROM isv_cuadre($1::date, $2::date)', p),
    db.query('SELECT contabilidad_inicio AS inicio FROM configuracion_negocio WHERE id = 1'),
  ]);
  const filas = (lado) => porTasa.rows.filter((f) => f.lado === lado).map(({ clave, nombre, tasa, base, isv }) => ({ clave, nombre, tasa, base, isv }));
  const suma = (lista) => r2(lista.reduce((s, f) => s + f.isv, 0));
  const ventas = filas('venta'); const compras = filas('compra');
  const totales = { ventas: suma(ventas), compras: suma(compras) };
  return {
    mes, desde: p[0], hasta: p[1], ventas, compras,
    totales: { ...totales, neto: r2(totales.ventas - totales.compras) },
    internasSinISV: internas.rows[0], cuadre: cuadre.rows, contabilidadDesde: inicio.rows[0].inicio,
  };
}

// ---------- CSV: los documentos que suman en el reporte, uno por impuesto ----------
const encabezadosCsv = (moneda) => {
  const m = moneda ? ` (${moneda})` : '';
  return ['Fecha', 'Movimiento', 'Número', 'Tipo', 'Cliente o proveedor', 'RTN o identidad', 'CAI', 'Impuesto', 'Tasa %', `Base${m}`, `ISV${m}`];
};
const MOVIMIENTOS = { venta: ['Venta', 'Anulación de venta'], compra: ['Compra', 'Anulación de compra'] };

async function documentosCsv(mes) {
  const { rows } = await db.query(
    `SELECT d.*, COALESCE(i.nombre, 'Sin impuesto indicado') AS impuesto
       FROM isv_documentos($1::date, $2::date) d LEFT JOIN impuestos i ON i.id = d.impuesto_id
      WHERE NOT d.sin_isv
      ORDER BY d.lado DESC, d.fecha, d.documento_id, d.anulacion, i.orden`, limites(mes)
  );
  return rows.map((d) => [
    d.fecha, MOVIMIENTOS[d.lado][d.anulacion ? 1 : 0], d.numero, d.tipo_documento === 'fiscal' ? 'Fiscal (CAI)' : 'Interno',
    d.tercero, d.rtn || '', d.cai || '', d.impuesto, Csv.decimal(d.tasa * 100), Csv.decimal(d.base), Csv.decimal(d.isv),
  ]);
}

module.exports = { NO_APLICA, aplica, meses, mesAnterior, leerMes, reporte, encabezadosCsv, documentosCsv };
