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

-- ---------------------------------------------------------------------
-- COMPRAS de inventario: suben el stock y el costo (promedio ponderado)
--   Pagada:    Inventario / Caja o Bancos     Por pagar: Inventario / Cuentas por pagar
-- p_items = [{"producto_id": 1, "variante_id": null, "cantidad": 10, "precio_unitario": 45.5}]
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION registrar_compra(
  p_proveedor_id BIGINT, p_items JSONB, p_fecha DATE, p_notas TEXT,
  p_estado VARCHAR, p_cuenta_clave VARCHAR, p_fecha_venc DATE, p_usuario_id BIGINT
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
  v_sub       NUMERIC;
  v_total     NUMERIC := 0;
  v_var_id    BIGINT;
  v_con_var   BOOLEAN;
  v_antes     NUMERIC;
  v_costo     NUMERIC;
  v_cuenta    BIGINT;
  v_pid       BIGINT;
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

  INSERT INTO compras (proveedor_id, total, fecha, notas, estado_pago, fecha_vencimiento, cuenta_id, usuario_id)
  VALUES (p_proveedor_id, 0, p_fecha, p_notas, p_estado, CASE WHEN p_estado = 'P' THEN p_fecha_venc END, v_cuenta, p_usuario_id)
  RETURNING id INTO v_compra_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_cant   := (v_item->>'cantidad')::NUMERIC;
    v_precio := (v_item->>'precio_unitario')::NUMERIC;
    v_var_id := NULLIF(v_item->>'variante_id', '')::BIGINT;

    IF v_cant IS NULL OR v_cant <= 0 THEN RAISE EXCEPTION 'Cantidad inválida en el producto %.', v_item->>'producto_id'; END IF;
    IF v_precio IS NULL OR v_precio < 0 THEN RAISE EXCEPTION 'Precio inválido en el producto %.', v_item->>'producto_id'; END IF;
    IF v_cant <> ROUND(v_cant, 2) OR v_precio <> ROUND(v_precio, 2) THEN
      RAISE EXCEPTION 'Cantidad y precio no pueden tener más de 2 decimales.';
    END IF;

    SELECT * INTO v_prod FROM productos WHERE id = (v_item->>'producto_id')::BIGINT FOR UPDATE;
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

    -- Existencias antes de esta compra (de todo el producto) para el costo promedio
    IF v_con_var THEN
      SELECT COALESCE(SUM(stock), 0) INTO v_antes FROM variantes_producto WHERE producto_id = v_prod.id AND activo;
      UPDATE variantes_producto SET stock = stock + v_cant
       WHERE id = v_var_id AND producto_id = v_prod.id AND activo;
      IF NOT FOUND THEN RAISE EXCEPTION 'La variante % no existe o no pertenece al producto "%".', v_var_id, v_prod.nombre; END IF;
    ELSE
      v_antes := v_prod.stock;
      UPDATE productos SET stock = stock + v_cant WHERE id = v_prod.id;
    END IF;

    v_costo := CASE WHEN v_antes > 0 THEN ROUND((v_antes * v_prod.precio_compra + v_cant * v_precio) / (v_antes + v_cant), 2) ELSE v_precio END;
    UPDATE productos SET precio_compra = v_costo WHERE id = v_prod.id;

    v_sub := ROUND(v_cant * v_precio, 2);
    INSERT INTO detalle_compra (compra_id, producto_id, variante_id, cantidad, precio_unitario, subtotal)
    VALUES (v_compra_id, v_prod.id, v_var_id, v_cant, v_precio, v_sub);
    v_total := v_total + v_sub;
  END LOOP;

  UPDATE compras SET total = v_total WHERE id = v_compra_id;

  IF v_total > 0 THEN
    v_pid := crear_partida(
      p_fecha, 'Compra de inventario #' || v_compra_id, 'compra', v_compra_id, p_usuario_id,
      jsonb_build_array(
        jsonb_build_object('clave', 'inventario', 'debe', v_total),
        CASE WHEN p_estado = 'C' THEN jsonb_build_object('cuenta_id', v_cuenta, 'haber', v_total) ELSE jsonb_build_object('clave', 'cxp', 'haber', v_total) END
      )
    );
    UPDATE compras SET partida_id = v_pid WHERE id = v_compra_id;
  END IF;
  RETURN jsonb_build_object('compra_id', v_compra_id, 'partida_id', v_pid, 'total', v_total);
END;
$$;
