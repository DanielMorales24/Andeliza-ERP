-- =====================================================================
-- funciones/40_ingresos_gastos.sql  |  Ingresos varios y gastos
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
-- INGRESOS varios (intereses, alquileres, servicios, inversiones, otros)
--   Cobrado:    Caja o Bancos / Ingreso      Por cobrar: Cuentas por cobrar / Ingreso
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION registrar_ingreso(
  p_tipo VARCHAR, p_descripcion TEXT, p_monto NUMERIC, p_fecha DATE, p_notas TEXT,
  p_estado VARCHAR, p_cuenta_clave VARCHAR, p_cliente_id BIGINT, p_fecha_venc DATE, p_usuario_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_id     BIGINT;
  v_pid    BIGINT;
  v_cuenta BIGINT;
BEGIN
  -- Un tipo es válido si existe su cuenta de ingreso activa en el plan de cuentas (ingreso_<tipo>).
  -- Agregar un tipo nuevo es agregar su cuenta (ver la migración 08), sin cambiar esta función.
  IF p_tipo IS NULL OR p_tipo !~ '^[a-z_]{1,30}$'
     OR NOT EXISTS (SELECT 1 FROM plan_cuentas WHERE clave = 'ingreso_' || p_tipo AND tipo = 'ingreso' AND activo) THEN
    RAISE EXCEPTION 'El tipo de ingreso no es válido.';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN RAISE EXCEPTION 'El monto del ingreso debe ser mayor que cero.'; END IF;
  IF p_monto <> ROUND(p_monto, 2) THEN RAISE EXCEPTION 'El monto no puede tener más de 2 decimales.'; END IF;
  IF p_estado NOT IN ('C', 'P') THEN RAISE EXCEPTION 'Indica si el ingreso está cobrado o por cobrar.'; END IF;
  p_fecha := COALESCE(p_fecha, hoy_negocio());
  IF p_estado = 'C' THEN v_cuenta := cuenta_efectivo(p_cuenta_clave); END IF;
  IF p_estado = 'P' AND p_fecha_venc IS NOT NULL AND p_fecha_venc < p_fecha THEN
    RAISE EXCEPTION 'La fecha de vencimiento no puede ser anterior a la fecha del ingreso.';
  END IF;

  INSERT INTO ingresos (tipo, descripcion, monto, fecha, notas, estado_cobro, fecha_vencimiento, cliente_id, cuenta_id, usuario_id)
  VALUES (p_tipo, LEFT(BTRIM(p_descripcion), 255), p_monto, p_fecha, p_notas, p_estado,
          CASE WHEN p_estado = 'P' THEN p_fecha_venc END, p_cliente_id, v_cuenta, p_usuario_id)
  RETURNING id INTO v_id;

  v_pid := crear_partida(
    p_fecha, 'Ingreso: ' || BTRIM(p_descripcion), 'ingreso', v_id, p_usuario_id,
    jsonb_build_array(
      CASE WHEN p_estado = 'C' THEN jsonb_build_object('cuenta_id', v_cuenta, 'debe', p_monto) ELSE jsonb_build_object('clave', 'cxc', 'debe', p_monto) END,
      jsonb_build_object('clave', 'ingreso_' || p_tipo, 'haber', p_monto)
    )
  );
  UPDATE ingresos SET partida_id = v_pid WHERE id = v_id;
  RETURN jsonb_build_object('ingreso_id', v_id, 'partida_id', v_pid);
END;
$$;

CREATE OR REPLACE FUNCTION anular_ingreso(p_ingreso_id BIGINT, p_usuario_id BIGINT, p_motivo TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_i ingresos%ROWTYPE;
BEGIN
  SELECT * INTO v_i FROM ingresos WHERE id = p_ingreso_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El ingreso no existe.'; END IF;
  IF v_i.anulado THEN RAISE EXCEPTION 'El ingreso ya está anulado.'; END IF;
  IF EXISTS (SELECT 1 FROM abonos_clientes WHERE ingreso_id = p_ingreso_id AND NOT anulado) THEN
    RAISE EXCEPTION 'Este ingreso tiene cobros registrados. Anula primero esos cobros.';
  END IF;
  IF v_i.partida_id IS NOT NULL THEN PERFORM anular_partida(v_i.partida_id, p_usuario_id, p_motivo); END IF;
  UPDATE ingresos SET anulado = TRUE WHERE id = p_ingreso_id;
  RETURN jsonb_build_object('ingreso_id', p_ingreso_id);
END;
$$;

-- ---------------------------------------------------------------------
-- GASTOS (logística, marketing, operativos, mantenimiento, otros)
--   Pagado:    Gasto / Caja o Bancos        Por pagar: Gasto / Cuentas por pagar
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION registrar_gasto(
  p_categoria VARCHAR, p_descripcion TEXT, p_monto NUMERIC, p_fecha DATE, p_notas TEXT,
  p_estado VARCHAR, p_cuenta_clave VARCHAR, p_proveedor_id BIGINT, p_fecha_venc DATE, p_usuario_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_id     BIGINT;
  v_pid    BIGINT;
  v_cuenta BIGINT;
BEGIN
  -- Una categoría es válida si existe su cuenta de gasto activa en el plan de cuentas (gasto_<categoría>).
  -- Agregar una categoría nueva es agregar su cuenta (ver la migración 08), sin cambiar esta función.
  IF p_categoria IS NULL OR p_categoria !~ '^[a-z_]{1,30}$'
     OR NOT EXISTS (SELECT 1 FROM plan_cuentas WHERE clave = 'gasto_' || p_categoria AND tipo = 'gasto' AND activo) THEN
    RAISE EXCEPTION 'La categoría del gasto no es válida.';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN RAISE EXCEPTION 'El monto del gasto debe ser mayor que cero.'; END IF;
  IF p_monto <> ROUND(p_monto, 2) THEN RAISE EXCEPTION 'El monto no puede tener más de 2 decimales.'; END IF;
  IF p_estado NOT IN ('C', 'P') THEN RAISE EXCEPTION 'Indica si el gasto está pagado o por pagar.'; END IF;
  p_fecha := COALESCE(p_fecha, hoy_negocio());
  IF p_estado = 'C' THEN v_cuenta := cuenta_efectivo(p_cuenta_clave); END IF;
  IF p_estado = 'P' AND p_fecha_venc IS NOT NULL AND p_fecha_venc < p_fecha THEN
    RAISE EXCEPTION 'La fecha de vencimiento no puede ser anterior a la fecha del gasto.';
  END IF;

  INSERT INTO gastos (categoria, descripcion, monto, fecha, notas, estado_pago, fecha_vencimiento, proveedor_id, cuenta_id, usuario_id)
  VALUES (p_categoria, LEFT(BTRIM(p_descripcion), 255), p_monto, p_fecha, p_notas, p_estado,
          CASE WHEN p_estado = 'P' THEN p_fecha_venc END, p_proveedor_id, v_cuenta, p_usuario_id)
  RETURNING id INTO v_id;

  v_pid := crear_partida(
    p_fecha, 'Gasto: ' || BTRIM(p_descripcion), 'gasto', v_id, p_usuario_id,
    jsonb_build_array(
      jsonb_build_object('clave', 'gasto_' || p_categoria, 'debe', p_monto),
      CASE WHEN p_estado = 'C' THEN jsonb_build_object('cuenta_id', v_cuenta, 'haber', p_monto) ELSE jsonb_build_object('clave', 'cxp', 'haber', p_monto) END
    )
  );
  UPDATE gastos SET partida_id = v_pid WHERE id = v_id;
  RETURN jsonb_build_object('gasto_id', v_id, 'partida_id', v_pid);
END;
$$;

CREATE OR REPLACE FUNCTION anular_gasto(p_gasto_id BIGINT, p_usuario_id BIGINT, p_motivo TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_g gastos%ROWTYPE;
BEGIN
  SELECT * INTO v_g FROM gastos WHERE id = p_gasto_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El gasto no existe.'; END IF;
  IF v_g.anulado THEN RAISE EXCEPTION 'El gasto ya está anulado.'; END IF;
  IF EXISTS (SELECT 1 FROM pagos_proveedores WHERE gasto_id = p_gasto_id AND NOT anulado) THEN
    RAISE EXCEPTION 'Este gasto tiene pagos registrados. Anula primero esos pagos.';
  END IF;
  IF v_g.partida_id IS NOT NULL THEN PERFORM anular_partida(v_g.partida_id, p_usuario_id, p_motivo); END IF;
  UPDATE gastos SET anulado = TRUE WHERE id = p_gasto_id;
  RETURN jsonb_build_object('gasto_id', p_gasto_id);
END;
$$;
