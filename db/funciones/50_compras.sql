-- =====================================================================
-- funciones/50_compras.sql  |  Compras de inventario (costo promedio ponderado)
--
-- Archivo REPETIBLE: lo aplica la herramienta de migraciones (db/migrar.js, ADR 006) cada vez que su
-- contenido cambia, y después repite db/seguridad.sql. Todo es CREATE OR REPLACE. Reglas:
--   - Una función que se elimina, o cuya firma o tipo de retorno cambia, necesita su DROP en una migración
--     versionada (o un DROP FUNCTION IF EXISTS aquí mismo, antes de crearla otra vez).
--   - Las tablas, columnas y datos nunca van aquí: van en db/migrations.
-- Antes de la Fase A todas las funciones vivían en db/functions.sql; se dividieron por módulo sin cambiar
-- ninguna definición (docs/evidencias/fase-a/funciones-antes-despues.txt).
-- =====================================================================

-- La Fase B1 agregó p_opciones: sin borrar la firma anterior habría dos funciones y ninguna llamada sabría cuál usar
DROP FUNCTION IF EXISTS registrar_compra(BIGINT, JSONB, DATE, TEXT, VARCHAR, VARCHAR, DATE, BIGINT);

-- ---------------------------------------------------------------------
-- COMPRAS de inventario: suben el stock y el costo (promedio ponderado)
--   Pagada:    Inventario + Crédito fiscal / Caja o Bancos     Por pagar: ... / Cuentas por pagar
-- p_items = [{"producto_id": 1, "variante_id": null, "cantidad": 10, "precio_unitario": 45.5, "impuesto_id": 1}]
--   El precio es sin ISV. Una línea sin impuesto_id no lleva ISV aparte: su precio es todo lo que se pagó.
-- p_opciones (Fase B1, ADR 015), todas opcionales:
--   numero_documento, cai, fecha_documento   la factura del proveedor
--   impuestos: [{impuesto_id, monto}]        el ISV de una tasa como viene en la factura, si difiere en centavos
--   total                                    el total que vio la persona: si no es el que resulta, no se registra
-- El ISV es crédito fiscal solo si el negocio está registrado y la factura trae número y CAI. Si no, es costo.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION registrar_compra(
  p_proveedor_id BIGINT, p_items JSONB, p_fecha DATE, p_notas TEXT,
  p_estado VARCHAR, p_cuenta_clave VARCHAR, p_fecha_venc DATE, p_usuario_id BIGINT, p_opciones JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_compra_id BIGINT;
  v_item      JSONB;
  v_prod      productos%ROWTYPE;
  v_cant      NUMERIC;
  v_precio    NUMERIC;
  v_subtotal  NUMERIC;
  v_isv       NUMERIC := 0;
  v_total     NUMERIC;
  v_var_id    BIGINT;
  v_con_var   BOOLEAN;
  v_antes     NUMERIC;
  v_costo     NUMERIC;
  v_cuenta    BIGINT;
  v_pid       BIGINT;
  v_numero    VARCHAR := NULLIF(btrim(p_opciones->>'numero_documento'), '');
  v_cai       VARCHAR := NULLIF(upper(btrim(p_opciones->>'cai')), '');
  v_fecha_doc DATE    := NULLIF(p_opciones->>'fecha_documento', '')::DATE;
  v_acredita  BOOLEAN;
  v_otra      BIGINT;
  v_escrito   NUMERIC;
  v_tolera    NUMERIC := parametro_numero('compras.tolerancia_isv');
  g           RECORD;
  d           RECORD;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La compra no tiene productos.';
  END IF;
  IF p_estado NOT IN ('C', 'P') THEN RAISE EXCEPTION 'Indica si la compra está pagada o por pagar.'; END IF;
  p_fecha := COALESCE(p_fecha, hoy_negocio());
  IF p_estado = 'C' THEN v_cuenta := cuenta_efectivo(p_cuenta_clave); END IF;
  IF p_estado = 'P' AND p_fecha_venc IS NOT NULL AND p_fecha_venc < p_fecha THEN
    RAISE EXCEPTION 'La fecha de vencimiento no puede ser anterior a la fecha de la compra.';
  END IF;

  -- La factura del proveedor
  IF v_cai IS NOT NULL THEN
    IF v_cai !~ '^[A-Z0-9]{6}(-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$' THEN RAISE EXCEPTION 'El CAI del proveedor no es válido: son 32 letras y números en grupos de seis.'; END IF;
    IF v_numero IS NULL THEN RAISE EXCEPTION 'Escribe el número de la factura del proveedor: con CAI, hace falta.'; END IF;
    IF v_numero !~ '^\d{3}-\d{3}-\d{2}-\d{8}$' THEN RAISE EXCEPTION 'El número de una factura con CAI tiene 16 dígitos, como 000-001-01-00000123.'; END IF;
  END IF;
  IF v_numero IS NOT NULL AND p_proveedor_id IS NULL THEN RAISE EXCEPTION 'Elige el proveedor que emitió la factura %.', v_numero; END IF;
  IF v_fecha_doc > p_fecha THEN RAISE EXCEPTION 'La fecha de la factura del proveedor no puede ser posterior a la de la compra.'; END IF;
  IF v_numero IS NOT NULL THEN
    SELECT id INTO v_otra FROM compras WHERE proveedor_id = p_proveedor_id AND numero_documento_proveedor = v_numero AND NOT anulada;
    IF FOUND THEN RAISE EXCEPTION 'La factura % de este proveedor ya está registrada: es la compra #%.', v_numero, v_otra; END IF;
  END IF;
  v_acredita := v_cai IS NOT NULL AND (SELECT regimen_fiscal FROM configuracion_negocio WHERE id = 1) = 'registrado';

  INSERT INTO compras (proveedor_id, subtotal, total, fecha, notas, estado_pago, fecha_vencimiento, cuenta_id, usuario_id,
                       numero_documento_proveedor, cai_proveedor, fecha_documento, acredita_isv)
  VALUES (p_proveedor_id, 0, 0, p_fecha, p_notas, p_estado, CASE WHEN p_estado = 'P' THEN p_fecha_venc END, v_cuenta, p_usuario_id,
          v_numero, v_cai, v_fecha_doc, v_acredita)
  RETURNING id INTO v_compra_id;

  -- 1. Las líneas, con la base de cada una. Los productos se bloquean todos juntos y en orden (ADR 008)
  PERFORM bloquear_productos(ARRAY(SELECT (value->>'producto_id')::BIGINT FROM jsonb_array_elements(p_items)));
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_cant   := (v_item->>'cantidad')::NUMERIC;
    v_precio := (v_item->>'precio_unitario')::NUMERIC;
    v_var_id := NULLIF(v_item->>'variante_id', '')::BIGINT;

    IF v_cant IS NULL OR v_cant <= 0 THEN RAISE EXCEPTION 'Cantidad inválida en el producto %.', v_item->>'producto_id'; END IF;
    IF v_precio IS NULL OR v_precio < 0 THEN RAISE EXCEPTION 'Precio inválido en el producto %.', v_item->>'producto_id'; END IF;
    IF v_cant <> ROUND(v_cant, 2) OR v_precio <> ROUND(v_precio, 2) THEN
      RAISE EXCEPTION 'Cantidad y precio no pueden tener más de 2 decimales.';
    END IF;

    SELECT * INTO v_prod FROM productos WHERE id = (v_item->>'producto_id')::BIGINT;
    IF NOT FOUND THEN RAISE EXCEPTION 'El producto % no existe.', v_item->>'producto_id'; END IF;
    IF NOT v_prod.activo THEN RAISE EXCEPTION 'El producto "%" está inactivo.', v_prod.nombre; END IF;
    IF v_prod.es_compuesto THEN RAISE EXCEPTION 'El kit "%" no se compra: se compran sus componentes.', v_prod.nombre; END IF;

    v_con_var := EXISTS (SELECT 1 FROM variantes_producto WHERE producto_id = v_prod.id AND activo);
    IF v_con_var AND v_var_id IS NULL THEN
      RAISE EXCEPTION 'El producto "%" requiere elegir una variante.', v_prod.nombre;
    END IF;
    IF NOT v_con_var AND v_var_id IS NOT NULL THEN
      RAISE EXCEPTION 'El producto "%" no tiene variantes.', v_prod.nombre;
    END IF;
    IF v_con_var AND NOT EXISTS (SELECT 1 FROM variantes_producto WHERE id = v_var_id AND producto_id = v_prod.id AND activo) THEN
      RAISE EXCEPTION 'La variante % no existe o no pertenece al producto "%".', v_var_id, v_prod.nombre;
    END IF;

    INSERT INTO detalle_compra (compra_id, producto_id, variante_id, cantidad, precio_unitario, subtotal, base, impuesto_id, tasa)
    SELECT v_compra_id, v_prod.id, v_var_id, v_cant, v_precio, ROUND(v_cant * v_precio, 2), ROUND(v_cant * v_precio, 2),
           i.id, COALESCE(tasa_de_impuesto(i.id, COALESCE(v_fecha_doc, p_fecha)), 0)
      FROM (SELECT NULLIF(v_item->>'impuesto_id', '')::BIGINT AS id) x LEFT JOIN impuestos i ON i.id = x.id;
  END LOOP;

  -- 2. El ISV: una vez por tasa y repartido entre sus líneas (ADR 013), o como viene en la factura del proveedor
  FOR g IN
    SELECT impuesto_id, tasa, ROUND(SUM(base) * tasa, 2) AS isv, array_agg(id ORDER BY id) AS ids, array_agg(base ORDER BY id) AS bases
      FROM detalle_compra WHERE compra_id = v_compra_id AND tasa > 0 GROUP BY impuesto_id, tasa ORDER BY impuesto_id
  LOOP
    SELECT (x->>'monto')::NUMERIC INTO v_escrito FROM jsonb_array_elements(COALESCE(p_opciones->'impuestos', '[]')) x WHERE (x->>'impuesto_id')::BIGINT = g.impuesto_id;
    IF v_escrito IS NOT NULL THEN
      IF v_escrito < 0 OR v_escrito <> ROUND(v_escrito, 2) OR ABS(v_escrito - g.isv) > v_tolera THEN
        RAISE EXCEPTION 'El ISV al % %% de esta compra es L % y solo puede ajustarse hasta L % para calzar con la factura del proveedor.',
          trim_scale(g.tasa * 100), to_char(g.isv, 'FM999,999,990.00'), to_char(v_tolera, 'FM999,990.00');
      END IF;
      g.isv := v_escrito;
    END IF;
    UPDATE detalle_compra dc SET impuesto = r.isv FROM unnest(g.ids, repartir(g.isv, g.bases)) AS r(id, isv) WHERE dc.id = r.id;
  END LOOP;

  SELECT SUM(base), SUM(impuesto) INTO v_subtotal, v_isv FROM detalle_compra WHERE compra_id = v_compra_id;
  v_total := v_subtotal + v_isv;
  IF p_opciones ? 'total' AND (p_opciones->>'total')::NUMERIC <> v_total THEN
    RAISE EXCEPTION 'El total de la compra es L %, no L %. Revisa el ISV y vuelve a guardar.', to_char(v_total, 'FM999,999,999,990.00'), to_char((p_opciones->>'total')::NUMERIC, 'FM999,999,999,990.00');
  END IF;
  UPDATE compras SET subtotal = v_subtotal, impuesto = v_isv, total = v_total WHERE id = v_compra_id;

  -- 3. Existencias y costo promedio. El ISV que no se acredita es parte del costo
  FOR d IN SELECT * FROM detalle_compra WHERE compra_id = v_compra_id ORDER BY id LOOP
    IF d.variante_id IS NOT NULL THEN
      SELECT COALESCE(SUM(stock), 0) INTO v_antes FROM variantes_producto WHERE producto_id = d.producto_id AND activo;
      UPDATE variantes_producto SET stock = stock + d.cantidad WHERE id = d.variante_id;
    ELSE
      SELECT stock INTO v_antes FROM productos WHERE id = d.producto_id;
      UPDATE productos SET stock = stock + d.cantidad WHERE id = d.producto_id;
    END IF;
    v_costo := d.cantidad * d.precio_unitario + CASE WHEN v_acredita THEN 0 ELSE d.impuesto END;
    UPDATE productos
       SET precio_compra = CASE WHEN v_antes > 0 THEN ROUND((v_antes * precio_compra + v_costo) / (v_antes + d.cantidad), 2) ELSE ROUND(v_costo / d.cantidad, 2) END
     WHERE id = d.producto_id;
  END LOOP;

  -- 4. El asiento
  IF v_total > 0 THEN
    v_pid := crear_partida(
      p_fecha, 'Compra de inventario #' || v_compra_id || COALESCE(', factura ' || v_numero, ''), 'compra', v_compra_id, p_usuario_id,
      (SELECT jsonb_agg(l) FROM (
         SELECT jsonb_build_object('clave', 'inventario', 'debe', v_total - CASE WHEN v_acredita THEN v_isv ELSE 0 END) AS l
          WHERE v_total > CASE WHEN v_acredita THEN v_isv ELSE 0 END
         UNION ALL
         SELECT jsonb_build_object('cuenta_id', i.cuenta_compra_id, 'debe', SUM(dc.impuesto))
           FROM detalle_compra dc JOIN impuestos i ON i.id = dc.impuesto_id
          WHERE dc.compra_id = v_compra_id AND v_acredita GROUP BY i.cuenta_compra_id HAVING SUM(dc.impuesto) > 0
         UNION ALL
         SELECT CASE WHEN p_estado = 'C' THEN jsonb_build_object('cuenta_id', v_cuenta, 'haber', v_total) ELSE jsonb_build_object('clave', 'cxp', 'haber', v_total) END
       ) x)
    );
    UPDATE compras SET partida_id = v_pid WHERE id = v_compra_id;
  END IF;
  RETURN jsonb_build_object('compra_id', v_compra_id, 'partida_id', v_pid, 'subtotal', v_subtotal, 'impuesto', v_isv, 'total', v_total, 'acredita_isv', v_acredita);
END;
$$;

-- ---------------------------------------------------------------------
-- ANULAR UNA COMPRA (Fase B1, ADR 003 y 015): sale el inventario que entró, al costo con el que entró, y la
-- contrapartida deshace el asiento completo. No se puede si tiene pagos vigentes, si ya no están las unidades o
-- si lo que queda no alcanza a cubrir ese costo (parte de él ya salió con lo vendido).
-- Si no quedan unidades y sobra costo, la diferencia aparece en «Conciliar inventario», como cualquier otra.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION anular_compra(p_compra_id BIGINT, p_usuario_id BIGINT, p_motivo TEXT, p_ip VARCHAR DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v         compras%ROWTYPE;
  d         RECORD;
  v_motivo  TEXT := NULLIF(BTRIM(p_motivo), '');
  v_hay     NUMERIC;
  v_resto   NUMERIC;
  v_partida BIGINT;
  v_reversa BIGINT;
BEGIN
  IF v_motivo IS NULL OR char_length(v_motivo) < 5 THEN
    RAISE EXCEPTION 'Escribe el motivo de la anulación (al menos 5 caracteres).';
  END IF;
  SELECT * INTO v FROM compras WHERE id = p_compra_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La compra no existe.'; END IF;
  IF v.anulada THEN RAISE EXCEPTION 'La compra #% ya está anulada.', p_compra_id; END IF;
  IF EXISTS (SELECT 1 FROM pagos_proveedores WHERE compra_id = p_compra_id AND NOT anulado) THEN
    RAISE EXCEPTION 'La compra #% tiene pagos registrados. Anula primero esos pagos en Finanzas → Cuentas por pagar.', p_compra_id;
  END IF;

  PERFORM bloquear_productos(ARRAY(SELECT producto_id FROM detalle_compra WHERE compra_id = p_compra_id));
  FOR d IN
    SELECT dc.producto_id, dc.variante_id, p.nombre || COALESCE(' (' || vp.nombre_variante || ')', '') AS nombre,
           EXISTS (SELECT 1 FROM variantes_producto x WHERE x.producto_id = dc.producto_id AND x.activo) AS con_variantes, COALESCE(vp.stock, p.stock) AS stock,
           SUM(dc.cantidad) AS cantidad, SUM(dc.cantidad * dc.precio_unitario + CASE WHEN v.acredita_isv THEN 0 ELSE dc.impuesto END) AS costo
      FROM detalle_compra dc JOIN productos p ON p.id = dc.producto_id LEFT JOIN variantes_producto vp ON vp.id = dc.variante_id
     WHERE dc.compra_id = p_compra_id
     GROUP BY dc.producto_id, dc.variante_id, p.nombre, vp.nombre_variante, vp.stock, p.stock
     ORDER BY dc.producto_id, dc.variante_id
  LOOP
    IF d.con_variantes <> (d.variante_id IS NOT NULL) THEN
      RAISE EXCEPTION '"%" cambió su forma de llevar el stock (con o sin variantes) después de esta compra: corrige sus existencias en Inventario.', d.nombre;
    END IF;
    IF d.stock < d.cantidad THEN
      RAISE EXCEPTION 'No se puede anular: la compra trajo % de "%" y solo quedan %.', trim_scale(d.cantidad), d.nombre, trim_scale(d.stock);
    END IF;

    -- El costo que queda para las unidades que quedan. Hasta un centavo por unidad es redondeo del promedio
    IF d.variante_id IS NOT NULL THEN SELECT SUM(stock) INTO v_hay FROM variantes_producto WHERE producto_id = d.producto_id AND activo;
    ELSE v_hay := d.stock; END IF;
    SELECT v_hay * precio_compra - d.costo INTO v_resto FROM productos WHERE id = d.producto_id;
    IF v_resto < -0.01 * v_hay THEN
      RAISE EXCEPTION 'No se puede anular: parte del costo de "%" ya salió con lo vendido y el inventario quedaría con costo negativo.', d.nombre;
    END IF;

    IF d.variante_id IS NOT NULL THEN UPDATE variantes_producto SET stock = stock - d.cantidad WHERE id = d.variante_id;
    ELSE UPDATE productos SET stock = stock - d.cantidad WHERE id = d.producto_id; END IF;
    IF v_hay > d.cantidad THEN
      UPDATE productos SET precio_compra = ROUND(GREATEST(v_resto, 0) / (v_hay - d.cantidad), 2) WHERE id = d.producto_id;
    END IF;
  END LOOP;

  SELECT id INTO v_partida FROM partidas WHERE origen_tipo = 'compra' AND origen_id = p_compra_id AND reversa_de IS NULL ORDER BY id LIMIT 1;
  IF v_partida IS NOT NULL THEN
    v_reversa := anular_partida(v_partida, p_usuario_id, 'compra #' || p_compra_id || ' — ' || v_motivo);
  END IF;
  UPDATE compras SET anulada = TRUE, anulada_en = NOW(), anulada_por = p_usuario_id, motivo_anulacion = LEFT(v_motivo, 300) WHERE id = p_compra_id;

  PERFORM registrar_auditoria(
    p_usuario_id, 'anular_compra', 'compras', p_compra_id,
    'Anuló la compra #' || p_compra_id || ' por ' || TO_CHAR(v.total, 'FM999999990.00') || ': ' || LEFT(v_motivo, 200),
    jsonb_build_object('total', v.total, 'impuesto', v.impuesto, 'factura_proveedor', v.numero_documento_proveedor, 'motivo', v_motivo,
                       'partida', v_partida, 'partida_anulacion', v_reversa),
    p_ip);
  RETURN jsonb_build_object('compra_id', p_compra_id, 'partida_anulacion_id', v_reversa);
END;
$$;
