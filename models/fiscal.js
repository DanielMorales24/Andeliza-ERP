// El CAI y el documento fiscal (Fase B1). Las reglas (un CAI activo por punto, rangos que no se pisan, un CAI
// usado no se cambia, qué datos necesita la factura) viven en la base: db/funciones/10_facturacion.sql.
const db = require('../db');
const { fecha } = require('../utils/formato');
const { armarGuia } = require('../utils/guiaFiscal');

const PREFIJO = "e.codigo || '-' || p.codigo || '-' || f.tipo_documento";

// Los CAI de esta instancia, los activos primero. Los registrados antes de la Fase B1 no tienen punto de emisión.
async function listarCais() {
  const { rows } = await db.query(
    `SELECT f.id, f.cai, f.activo, f.punto_emision_id, ${PREFIJO} AS prefijo, p.nombre AS punto, f.fecha_limite, f.pie_legal,
            f.rango_inicio, f.rango_fin, f.primer_numero, f.numero_actual, f.rango_fin - f.numero_actual AS restantes,
            f.fecha_limite - hoy_negocio() AS dias, f.numero_actual >= f.primer_numero AS usado
       FROM configuracion_fiscal f
       LEFT JOIN puntos_emision p ON p.id = f.punto_emision_id
       LEFT JOIN establecimientos e ON e.id = p.establecimiento_id
      ORDER BY f.activo DESC, f.id DESC`
  );
  return rows;
}

const uno = async (texto, params) => (await db.query(texto, params)).rows[0] || null;

const crearCai = (d) => uno(
  `INSERT INTO configuracion_fiscal (punto_emision_id, cai, rango_inicio, rango_fin, primer_numero, numero_actual, fecha_limite, pie_legal, activo)
   VALUES ($1, $2, $3, $4, $5, $5 - 1, $6, $7, TRUE) RETURNING id`,
  [d.puntoId, d.cai, d.rangoInicio, d.rangoFin, d.primerNumero, d.fechaLimite, d.pieLegal]
);

// Corregir un CAI que todavía no emitió nada; de uno usado, la base solo acepta el pie legal
async function actualizarCai(id, d) {
  return uno(
    `UPDATE configuracion_fiscal
        SET punto_emision_id = $2, cai = $3, rango_inicio = $4, rango_fin = $5, primer_numero = $6, fecha_limite = $7, pie_legal = $8,
            numero_actual = CASE WHEN numero_actual >= primer_numero THEN numero_actual ELSE $6 - 1 END
      WHERE id = $1 AND punto_emision_id IS NOT NULL RETURNING id, activo`,
    [id, d.puntoId, d.cai, d.rangoInicio, d.rangoFin, d.primerNumero, d.fechaLimite, d.pieLegal]
  );
}
const cambiarEstadoCai = (id, activo) => uno('UPDATE configuracion_fiscal SET activo = $2 WHERE id = $1 RETURNING id, cai', [id, activo]);

// Con qué factura el punto predeterminado del negocio:
//   { modo: 'interno', siguiente }                                     sin CAI activo
//   { modo: 'sar', punto, siguiente, restantes, fechaLimite, dias }    con CAI
//   { modo: 'sar', punto, sinCai: true }                               hay CAI, pero no en este punto: no puede dar factura
// Con CAI, `bloqueo` dice por qué la próxima factura fiscal se rechazaría (null si va a salir).
async function modoFacturacion() {
  const r = await uno(
    `SELECT e.codigo || '-' || p.codigo AS punto, f.id, f.rango_fin - f.numero_actual AS restantes, f.fecha_limite, f.fecha_limite - hoy_negocio() AS dias,
            formato_numero_fiscal(${PREFIJO}, f.numero_actual + 1) AS siguiente,
            EXISTS (SELECT 1 FROM configuracion_fiscal WHERE activo AND punto_emision_id IS NOT NULL) AS con_cai,
            n.prefijo_factura_interna || '-' || CASE WHEN n.numero_factura_interna < 999999 THEN LPAD((n.numero_factura_interna + 1)::TEXT, 6, '0')
                                                     ELSE (n.numero_factura_interna + 1)::TEXT END AS siguiente_interna
       FROM configuracion_negocio n
       JOIN puntos_emision p ON p.id = n.punto_emision_id
       JOIN establecimientos e ON e.id = p.establecimiento_id
       LEFT JOIN configuracion_fiscal f ON f.punto_emision_id = p.id AND f.tipo_documento = '01' AND f.activo
      WHERE n.id = 1`
  );
  if (!r) return null;
  if (!r.con_cai) return { modo: 'interno', siguiente: r.siguiente_interna };
  const sar = { modo: 'sar', punto: r.punto, siguienteInterna: r.siguiente_interna };
  if (r.id === null) return { ...sar, sinCai: true, bloqueo: `El punto ${r.punto} no tiene un CAI activo.` };
  const bloqueo = r.dias < 0 ? `El CAI venció el ${fecha(r.fecha_limite)}.` : r.restantes <= 0 ? 'El CAI ya usó todos sus números.' : null;
  return { ...sar, siguiente: bloqueo ? null : r.siguiente, restantes: r.restantes, fechaLimite: r.fecha_limite, dias: r.dias, bloqueo };
}

// Qué tiene y qué le falta al negocio para dar facturas con CAI (utils/guiaFiscal.js). Se mira el CAI del punto
// predeterminado: el activo o, si no hay, el último que se registró.
async function guia() {
  const f = await uno(
    `SELECT n.regimen_fiscal AS regimen, datos_fiscales_faltantes(n) AS faltan,
            jsonb_build_object('razon_social', n.razon_social, 'rtn', n.rtn, 'direccion', n.direccion, 'telefono', n.telefono, 'correo', n.correo) AS negocio,
            jsonb_build_object('establecimiento', e.codigo, 'nombre_establecimiento', e.nombre, 'punto', p.codigo, 'nombre_punto', p.nombre) AS punto,
            k.cai
       FROM configuracion_negocio n
       JOIN puntos_emision p ON p.id = n.punto_emision_id
       JOIN establecimientos e ON e.id = p.establecimiento_id
       LEFT JOIN LATERAL (
         SELECT jsonb_build_object('cai', f.cai, 'activo', f.activo, 'restantes', f.rango_fin - f.numero_actual,
                  'desde', formato_numero_fiscal(${PREFIJO}, f.rango_inicio), 'hasta', formato_numero_fiscal(${PREFIJO}, f.rango_fin),
                  'ultimo', CASE WHEN f.numero_actual >= f.rango_inicio THEN formato_numero_fiscal(${PREFIJO}, f.numero_actual) END,
                  'proximo', CASE WHEN f.numero_actual < f.rango_fin THEN formato_numero_fiscal(${PREFIJO}, f.numero_actual + 1) END,
                  'fecha_limite', f.fecha_limite, 'dias', f.fecha_limite - hoy_negocio()) AS cai
           FROM configuracion_fiscal f
          WHERE f.punto_emision_id = p.id AND f.tipo_documento = '01'
          ORDER BY f.activo DESC, f.id DESC LIMIT 1) k ON TRUE
      WHERE n.id = 1`
  );
  return armarGuia(f);
}

// El documento fiscal de una venta: la copia de lo que decía la factura al emitirla
const documentoDeVenta = (ventaId) => uno('SELECT * FROM documentos_fiscales WHERE venta_id = $1', [ventaId]);

// Facturas anteriores a la Fase B1 (CAI-00000001): el CAI con el que se emitieron
const porCai = (cai) => uno(
  'SELECT cai, rango_inicio, rango_fin, fecha_limite, pie_legal FROM configuracion_fiscal WHERE cai = $1 ORDER BY activo DESC, id DESC LIMIT 1', [cai]
);

module.exports = { listarCais, crearCai, actualizarCai, cambiarEstadoCai, modoFacturacion, guia, documentoDeVenta, porCai };
