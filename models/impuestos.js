// Impuestos y régimen fiscal del negocio (Fase B1, ADR 012 a 014). El catálogo, la tasa vigente y las reglas
// viven en la base: db/migrations/15_fase_b1_impuestos.sql y db/funciones/12_impuestos.sql.
const db = require('../db');

const uno = async (texto, params) => (await db.query(texto, params)).rows[0] || null;

// Todo lo que hace falta para calcular una venta. Es lo que recibe la caja y lo que usa el servidor al cobrar:
//   { regimen, incluidos, enInternas, tope, porDefecto, impuestos: [{ id, clave, nombre, tipo, tasa }] }
async function reglas() {
  const r = await uno(
    `SELECT n.regimen_fiscal AS regimen, n.isv_en_facturas_internas AS internas,
            (parametro_vigente('ventas.precios_incluyen_isv') #>> '{}')::boolean AS incluidos,
            parametro_numero('facturacion.tope_consumidor_final') AS tope,
            (SELECT clave FROM impuestos WHERE id = impuesto_por_defecto()) AS por_defecto,
            (SELECT jsonb_agg(jsonb_build_object('id', id, 'clave', clave, 'nombre', nombre, 'tipo', tipo, 'tasa', tasa_de_impuesto(id)) ORDER BY orden)
               FROM impuestos WHERE activo) AS impuestos
       FROM configuracion_negocio n WHERE n.id = 1`
  );
  return { regimen: r.regimen, incluidos: r.incluidos, enInternas: r.internas, tope: r.tope, porDefecto: r.por_defecto, impuestos: r.impuestos };
}

// Los que puede llevar un producto de este negocio: ninguno que elegir si no está registrado
const paraProductos = (r) => (r.regimen === 'registrado' ? r.impuestos.filter((i) => i.tipo !== 'no_gravado') : []);

const cambiarRegimen = async ({ regimen, impuesto, usuarioId, ip }) => (await uno(
  'SELECT cambiar_regimen_fiscal($1, $2, $3, $4) AS r', [regimen, impuesto || null, usuarioId, ip || null]
)).r;

const guardarOpciones = (porDefecto, internas) => db.query(
  'UPDATE configuracion_negocio SET impuesto_defecto_id = (SELECT id FROM impuestos WHERE clave = $1), isv_en_facturas_internas = $2 WHERE id = 1',
  [porDefecto, internas]
);

module.exports = { reglas, paraProductos, cambiarRegimen, guardarOpciones };
