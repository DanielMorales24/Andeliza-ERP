-- =====================================================================
-- funciones/60_cxc_cxp.sql  |  Abonos de clientes y pagos a proveedores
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
-- ABONOS de clientes (Caja o Bancos / Cuentas por cobrar). Parciales o totales.
-- Cuando el saldo llega a cero, la venta (o el ingreso) pasa a cobrada.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION registrar_abono_cliente(
  p_venta_id BIGINT, p_ingreso_id BIGINT, p_monto NUMERIC, p_fecha DATE,
  p_cuenta_clave VARCHAR, p_notas TEXT, p_usuario_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_venta   ventas%ROWTYPE;
  v_ing     ingresos%ROWTYPE;
  v_saldo   NUMERIC;
  v_nuevo   NUMERIC;
  v_fdoc    DATE;
  v_ref     TEXT;
  v_cuenta  BIGINT;
  v_abono   BIGINT;
  v_pid     BIGINT;
BEGIN
  IF (p_venta_id IS NULL) = (p_ingreso_id IS NULL) THEN
    RAISE EXCEPTION 'Indica si el abono es de una factura o de un ingreso por cobrar.';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN RAISE EXCEPTION 'El monto del abono debe ser mayor que cero.'; END IF;
  IF p_monto <> ROUND(p_monto, 2) THEN RAISE EXCEPTION 'El monto no puede tener más de 2 decimales.'; END IF;
  v_cuenta := cuenta_efectivo(p_cuenta_clave);
  p_fecha := COALESCE(p_fecha, hoy_negocio());

  IF p_venta_id IS NOT NULL THEN
    SELECT * INTO v_venta FROM ventas WHERE id = p_venta_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La factura no existe.'; END IF;
    IF v_venta.anulada THEN RAISE EXCEPTION 'La factura % está anulada: no se le pueden registrar cobros.', v_venta.numero_factura; END IF;
    IF v_venta.estado <> 'P' THEN RAISE EXCEPTION 'La factura % ya está pagada.', v_venta.numero_factura; END IF;
    v_saldo := ROUND(v_venta.total - COALESCE((SELECT SUM(monto) FROM abonos_clientes WHERE venta_id = p_venta_id AND NOT anulado), 0), 2);
    v_fdoc  := fecha_local(v_venta.creado_en);
    v_ref   := 'factura ' || v_venta.numero_factura;
  ELSE
    SELECT * INTO v_ing FROM ingresos WHERE id = p_ingreso_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El ingreso no existe.'; END IF;
    IF v_ing.anulado THEN RAISE EXCEPTION 'El ingreso está anulado.'; END IF;
    IF v_ing.estado_cobro <> 'P' THEN RAISE EXCEPTION 'El ingreso "%" ya está cobrado.', v_ing.descripcion; END IF;
    v_saldo := ROUND(v_ing.monto - COALESCE((SELECT SUM(monto) FROM abonos_clientes WHERE ingreso_id = p_ingreso_id AND NOT anulado), 0), 2);
    v_fdoc  := v_ing.fecha;
    v_ref   := 'ingreso "' || v_ing.descripcion || '"';
  END IF;

  IF p_monto > v_saldo THEN
    RAISE EXCEPTION 'El abono (%) es mayor que el saldo pendiente (%).', TO_CHAR(p_monto, 'FM999999990.00'), TO_CHAR(v_saldo, 'FM999999990.00');
  END IF;
  IF p_fecha < v_fdoc THEN
    RAISE EXCEPTION 'La fecha del abono no puede ser anterior a la del documento (%).', TO_CHAR(v_fdoc, 'DD/MM/YYYY');
  END IF;

  INSERT INTO abonos_clientes (venta_id, ingreso_id, monto, fecha, cuenta_id, notas, usuario_id)
  VALUES (p_venta_id, p_ingreso_id, p_monto, p_fecha, v_cuenta, p_notas, p_usuario_id)
  RETURNING id INTO v_abono;

  v_pid := crear_partida(
    p_fecha, 'Abono a ' || v_ref, 'abono_cliente', v_abono, p_usuario_id,
    jsonb_build_array(jsonb_build_object('cuenta_id', v_cuenta, 'debe', p_monto), jsonb_build_object('clave', 'cxc', 'haber', p_monto))
  );
  UPDATE abonos_clientes SET partida_id = v_pid WHERE id = v_abono;

  v_nuevo := ROUND(v_saldo - p_monto, 2);
  IF v_nuevo = 0 THEN
    IF p_venta_id IS NOT NULL THEN UPDATE ventas SET estado = 'C' WHERE id = p_venta_id;
    ELSE UPDATE ingresos SET estado_cobro = 'C' WHERE id = p_ingreso_id; END IF;
  END IF;
  RETURN jsonb_build_object('abono_id', v_abono, 'partida_id', v_pid, 'saldo', v_nuevo, 'pagada', v_nuevo = 0);
END;
$$;

CREATE OR REPLACE FUNCTION anular_abono_cliente(p_abono_id BIGINT, p_usuario_id BIGINT, p_motivo TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_a abonos_clientes%ROWTYPE;
BEGIN
  SELECT * INTO v_a FROM abonos_clientes WHERE id = p_abono_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El abono no existe.'; END IF;
  IF v_a.anulado THEN RAISE EXCEPTION 'El abono ya está anulado.'; END IF;

  IF v_a.venta_id IS NOT NULL THEN PERFORM 1 FROM ventas WHERE id = v_a.venta_id FOR UPDATE;
  ELSE PERFORM 1 FROM ingresos WHERE id = v_a.ingreso_id FOR UPDATE; END IF;

  PERFORM anular_partida(v_a.partida_id, p_usuario_id, COALESCE(p_motivo, 'abono anulado'));
  UPDATE abonos_clientes SET anulado = TRUE, anulado_en = NOW(), motivo_anulacion = p_motivo WHERE id = p_abono_id;

  -- La deuda vuelve a estar pendiente
  IF v_a.venta_id IS NOT NULL THEN UPDATE ventas SET estado = 'P' WHERE id = v_a.venta_id AND estado = 'C';
  ELSE UPDATE ingresos SET estado_cobro = 'P' WHERE id = v_a.ingreso_id AND estado_cobro = 'C'; END IF;
  RETURN jsonb_build_object('abono_id', p_abono_id);
END;
$$;

-- ---------------------------------------------------------------------
-- PAGOS a proveedores (Cuentas por pagar / Caja o Bancos). Parciales o totales.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION registrar_pago_proveedor(
  p_compra_id BIGINT, p_gasto_id BIGINT, p_monto NUMERIC, p_fecha DATE,
  p_cuenta_clave VARCHAR, p_notas TEXT, p_usuario_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_compra  compras%ROWTYPE;
  v_gasto   gastos%ROWTYPE;
  v_saldo   NUMERIC;
  v_nuevo   NUMERIC;
  v_fdoc    DATE;
  v_ref     TEXT;
  v_cuenta  BIGINT;
  v_pago    BIGINT;
  v_pid     BIGINT;
BEGIN
  IF (p_compra_id IS NULL) = (p_gasto_id IS NULL) THEN
    RAISE EXCEPTION 'Indica si el pago es de una compra o de un gasto por pagar.';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN RAISE EXCEPTION 'El monto del pago debe ser mayor que cero.'; END IF;
  IF p_monto <> ROUND(p_monto, 2) THEN RAISE EXCEPTION 'El monto no puede tener más de 2 decimales.'; END IF;
  v_cuenta := cuenta_efectivo(p_cuenta_clave);
  p_fecha := COALESCE(p_fecha, hoy_negocio());

  IF p_compra_id IS NOT NULL THEN
    SELECT * INTO v_compra FROM compras WHERE id = p_compra_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La compra no existe.'; END IF;
    IF v_compra.anulada THEN RAISE EXCEPTION 'La compra #% está anulada.', p_compra_id; END IF;
    IF v_compra.estado_pago <> 'P' THEN RAISE EXCEPTION 'La compra #% ya está pagada.', p_compra_id; END IF;
    v_saldo := ROUND(v_compra.total - COALESCE((SELECT SUM(monto) FROM pagos_proveedores WHERE compra_id = p_compra_id AND NOT anulado), 0), 2);
    v_fdoc  := v_compra.fecha;
    v_ref   := 'compra #' || p_compra_id;
  ELSE
    SELECT * INTO v_gasto FROM gastos WHERE id = p_gasto_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El gasto no existe.'; END IF;
    IF v_gasto.anulado THEN RAISE EXCEPTION 'El gasto está anulado.'; END IF;
    IF v_gasto.estado_pago <> 'P' THEN RAISE EXCEPTION 'El gasto "%" ya está pagado.', v_gasto.descripcion; END IF;
    v_saldo := ROUND(v_gasto.monto - COALESCE((SELECT SUM(monto) FROM pagos_proveedores WHERE gasto_id = p_gasto_id AND NOT anulado), 0), 2);
    v_fdoc  := v_gasto.fecha;
    v_ref   := 'gasto "' || v_gasto.descripcion || '"';
  END IF;

  IF p_monto > v_saldo THEN
    RAISE EXCEPTION 'El pago (%) es mayor que el saldo pendiente (%).', TO_CHAR(p_monto, 'FM999999990.00'), TO_CHAR(v_saldo, 'FM999999990.00');
  END IF;
  IF p_fecha < v_fdoc THEN
    RAISE EXCEPTION 'La fecha del pago no puede ser anterior a la del documento (%).', TO_CHAR(v_fdoc, 'DD/MM/YYYY');
  END IF;

  INSERT INTO pagos_proveedores (compra_id, gasto_id, monto, fecha, cuenta_id, notas, usuario_id)
  VALUES (p_compra_id, p_gasto_id, p_monto, p_fecha, v_cuenta, p_notas, p_usuario_id)
  RETURNING id INTO v_pago;

  v_pid := crear_partida(
    p_fecha, 'Pago de ' || v_ref, 'pago_proveedor', v_pago, p_usuario_id,
    jsonb_build_array(jsonb_build_object('clave', 'cxp', 'debe', p_monto), jsonb_build_object('cuenta_id', v_cuenta, 'haber', p_monto))
  );
  UPDATE pagos_proveedores SET partida_id = v_pid WHERE id = v_pago;

  v_nuevo := ROUND(v_saldo - p_monto, 2);
  IF v_nuevo = 0 THEN
    IF p_compra_id IS NOT NULL THEN UPDATE compras SET estado_pago = 'C' WHERE id = p_compra_id;
    ELSE UPDATE gastos SET estado_pago = 'C' WHERE id = p_gasto_id; END IF;
  END IF;
  RETURN jsonb_build_object('pago_id', v_pago, 'partida_id', v_pid, 'saldo', v_nuevo, 'pagada', v_nuevo = 0);
END;
$$;

CREATE OR REPLACE FUNCTION anular_pago_proveedor(p_pago_id BIGINT, p_usuario_id BIGINT, p_motivo TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_p pagos_proveedores%ROWTYPE;
BEGIN
  SELECT * INTO v_p FROM pagos_proveedores WHERE id = p_pago_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El pago no existe.'; END IF;
  IF v_p.anulado THEN RAISE EXCEPTION 'El pago ya está anulado.'; END IF;

  IF v_p.compra_id IS NOT NULL THEN PERFORM 1 FROM compras WHERE id = v_p.compra_id FOR UPDATE;
  ELSE PERFORM 1 FROM gastos WHERE id = v_p.gasto_id FOR UPDATE; END IF;

  PERFORM anular_partida(v_p.partida_id, p_usuario_id, COALESCE(p_motivo, 'pago anulado'));
  UPDATE pagos_proveedores SET anulado = TRUE, anulado_en = NOW(), motivo_anulacion = p_motivo WHERE id = p_pago_id;

  IF v_p.compra_id IS NOT NULL THEN UPDATE compras SET estado_pago = 'P' WHERE id = v_p.compra_id AND estado_pago = 'C';
  ELSE UPDATE gastos SET estado_pago = 'P' WHERE id = v_p.gasto_id AND estado_pago = 'C'; END IF;
  RETURN jsonb_build_object('pago_id', p_pago_id);
END;
$$;
