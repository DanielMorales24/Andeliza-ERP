-- =====================================================================
-- funciones/30_contabilidad.sql  |  Partidas, cuentas, contabilización de ventas, apertura y cuadre de inventario
--
-- Archivo REPETIBLE: lo aplica la herramienta de migraciones (db/migrar.js, ADR 006) cada vez que su
-- contenido cambia, y después repite db/seguridad.sql. Todo es CREATE OR REPLACE. Reglas:
--   - Una función que se elimina, o cuya firma o tipo de retorno cambia, necesita su DROP en una migración
--     versionada (o un DROP FUNCTION IF EXISTS aquí mismo, antes de crearla otra vez).
--   - Las tablas, columnas y datos nunca van aquí: van en db/migrations.
-- Antes de la Fase A todas las funciones vivían en db/functions.sql; se dividieron por módulo sin cambiar
-- ninguna definición (docs/evidencias/fase-a/funciones-antes-despues.txt).
-- =====================================================================

-- =====================================================================
-- CONTABILIDAD (Fase 4)
-- Todas las operaciones de dinero pasan por estas funciones: cada una guarda
-- el documento y su partida en la misma transacción, o no guarda nada.
-- =====================================================================

-- Id de una cuenta a partir de su clave estable ('caja', 'cxc', 'ventas'...)
CREATE OR REPLACE FUNCTION cuenta_por_clave(p_clave VARCHAR)
RETURNS BIGINT
LANGUAGE plpgsql STABLE
AS $$
DECLARE
  v_id BIGINT;
BEGIN
  SELECT id INTO v_id FROM plan_cuentas WHERE clave = p_clave AND activo;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'No existe la cuenta contable "%" en el plan de cuentas.', p_clave;
  END IF;
  RETURN v_id;
END;
$$;

-- Cuenta donde entra o sale el dinero: solo Caja o Bancos
CREATE OR REPLACE FUNCTION cuenta_efectivo(p_clave VARCHAR)
RETURNS BIGINT
LANGUAGE plpgsql STABLE
AS $$
BEGIN
  IF p_clave IS NULL OR p_clave NOT IN ('caja', 'bancos') THEN
    RAISE EXCEPTION 'Elige si el dinero entra o sale de Caja o de Bancos.';
  END IF;
  RETURN cuenta_por_clave(p_clave);
END;
$$;

-- ---------------------------------------------------------------------
-- crear_partida: el único camino para escribir en el libro diario.
-- p_lineas = [{"clave": "caja", "debe": 100}, {"cuenta_id": 7, "haber": 100, "detalle": "..."}]
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION crear_partida(
  p_fecha        DATE,
  p_descripcion  TEXT,
  p_origen_tipo  VARCHAR,
  p_origen_id    BIGINT,
  p_usuario_id   BIGINT,
  p_lineas       JSONB,
  p_reversa_de   BIGINT DEFAULT NULL
)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  v_inicio  DATE;
  v_numero  INT;
  v_id      BIGINT;
  v_linea   JSONB;
  v_cuenta  BIGINT;
  v_debe    NUMERIC;
  v_haber   NUMERIC;
  v_tdebe   NUMERIC := 0;
  v_thaber  NUMERIC := 0;
BEGIN
  SELECT contabilidad_inicio INTO v_inicio FROM configuracion_negocio WHERE id = 1;
  IF v_inicio IS NULL THEN
    RAISE EXCEPTION 'La contabilidad todavía no se ha iniciado. Inícialas desde Finanzas.';
  END IF;

  p_fecha := COALESCE(p_fecha, hoy_negocio());
  IF p_fecha < v_inicio THEN
    RAISE EXCEPTION 'La fecha (%) es anterior al inicio de la contabilidad (%).', TO_CHAR(p_fecha, 'DD/MM/YYYY'), TO_CHAR(v_inicio, 'DD/MM/YYYY');
  END IF;
  IF p_fecha > hoy_negocio() THEN
    RAISE EXCEPTION 'La fecha no puede ser futura.';
  END IF;
  IF p_descripcion IS NULL OR BTRIM(p_descripcion) = '' THEN
    RAISE EXCEPTION 'La partida necesita una descripción.';
  END IF;
  IF p_lineas IS NULL OR jsonb_typeof(p_lineas) <> 'array' OR jsonb_array_length(p_lineas) < 2 THEN
    RAISE EXCEPTION 'Una partida necesita al menos dos líneas.';
  END IF;

  -- Número correlativo sin saltos (el UPDATE bloquea la fila: dos partidas a la vez no repiten número)
  UPDATE configuracion_negocio SET numero_partida_actual = numero_partida_actual + 1
   WHERE id = 1 RETURNING numero_partida_actual INTO v_numero;

  INSERT INTO partidas (numero, fecha, descripcion, origen_tipo, origen_id, reversa_de, usuario_id)
  VALUES ('P-' || LPAD(v_numero::TEXT, 6, '0'), p_fecha, LEFT(BTRIM(p_descripcion), 300), p_origen_tipo, p_origen_id, p_reversa_de, p_usuario_id)
  RETURNING id INTO v_id;

  FOR v_linea IN SELECT value FROM jsonb_array_elements(p_lineas) LOOP
    v_debe  := COALESCE((v_linea->>'debe')::NUMERIC, 0);
    v_haber := COALESCE((v_linea->>'haber')::NUMERIC, 0);
    IF v_debe <> ROUND(v_debe, 2) OR v_haber <> ROUND(v_haber, 2) THEN
      RAISE EXCEPTION 'Los montos de la partida no pueden tener más de 2 decimales.';
    END IF;
    IF v_debe < 0 OR v_haber < 0 OR (v_debe > 0) = (v_haber > 0) THEN
      RAISE EXCEPTION 'Cada línea debe llevar un monto mayor que cero en el Debe o en el Haber (no en ambos).';
    END IF;

    IF v_linea ? 'cuenta_id' THEN
      v_cuenta := (v_linea->>'cuenta_id')::BIGINT;
      PERFORM 1 FROM plan_cuentas WHERE id = v_cuenta AND activo;
      IF NOT FOUND THEN RAISE EXCEPTION 'La cuenta contable % no existe o está inactiva.', v_cuenta; END IF;
    ELSE
      v_cuenta := cuenta_por_clave(v_linea->>'clave');
    END IF;

    INSERT INTO partida_lineas (partida_id, cuenta_id, debe, haber, detalle)
    VALUES (v_id, v_cuenta, v_debe, v_haber, LEFT(v_linea->>'detalle', 200));
    v_tdebe  := v_tdebe + v_debe;
    v_thaber := v_thaber + v_haber;
  END LOOP;

  IF v_tdebe <> v_thaber THEN
    RAISE EXCEPTION 'La partida no cuadra: Debe % y Haber %.', v_tdebe, v_thaber;
  END IF;
  RETURN v_id;
END;
$$;

-- Contrapartida: copia una partida con el Debe y el Haber invertidos. Es la forma de "anular".
CREATE OR REPLACE FUNCTION anular_partida(p_partida_id BIGINT, p_usuario_id BIGINT, p_motivo TEXT DEFAULT NULL)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  v_p      partidas%ROWTYPE;
  v_lineas JSONB;
BEGIN
  SELECT * INTO v_p FROM partidas WHERE id = p_partida_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La partida no existe.'; END IF;
  IF v_p.origen_tipo = 'anulacion' THEN RAISE EXCEPTION 'Una anulación no se puede anular.'; END IF;
  IF EXISTS (SELECT 1 FROM partidas WHERE reversa_de = v_p.id) THEN
    RAISE EXCEPTION 'La partida % ya está anulada.', v_p.numero;
  END IF;

  SELECT jsonb_agg(jsonb_build_object('cuenta_id', cuenta_id, 'debe', haber, 'haber', debe, 'detalle', detalle) ORDER BY id)
    INTO v_lineas FROM partida_lineas WHERE partida_id = v_p.id;

  RETURN crear_partida(
    hoy_negocio(),
    'Anulación de ' || v_p.numero || COALESCE(': ' || NULLIF(BTRIM(p_motivo), ''), ''),
    'anulacion', v_p.id, p_usuario_id, v_lineas, v_p.id
  );
END;
$$;

-- Solo las partidas manuales y los ajustes de inventario se anulan directamente;
-- el resto se anula desde su documento (abono, pago, ingreso, gasto)
CREATE OR REPLACE FUNCTION anular_partida_manual(p_partida_id BIGINT, p_usuario_id BIGINT, p_motivo TEXT DEFAULT NULL)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  v_tipo VARCHAR;
BEGIN
  SELECT origen_tipo INTO v_tipo FROM partidas WHERE id = p_partida_id;
  IF v_tipo IS NULL THEN RAISE EXCEPTION 'La partida no existe.'; END IF;
  IF v_tipo NOT IN ('manual', 'ajuste_inventario', 'saldo_inicial') THEN
    RAISE EXCEPTION 'Esta partida la generó el sistema (%). Anúlala desde el documento que la originó.', v_tipo;
  END IF;
  RETURN anular_partida(p_partida_id, p_usuario_id, p_motivo);
END;
$$;

CREATE OR REPLACE FUNCTION registrar_partida_manual(p_fecha DATE, p_descripcion TEXT, p_lineas JSONB, p_usuario_id BIGINT)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN crear_partida(p_fecha, p_descripcion, 'manual', NULL, p_usuario_id, p_lineas);
END;
$$;

CREATE OR REPLACE FUNCTION registrar_saldo_inicial(p_cuenta_clave VARCHAR, p_monto NUMERIC, p_fecha DATE, p_usuario_id BIGINT)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuenta BIGINT := cuenta_efectivo(p_cuenta_clave);
BEGIN
  IF p_monto IS NULL OR p_monto <= 0 THEN RAISE EXCEPTION 'El saldo inicial debe ser mayor que cero.'; END IF;
  RETURN crear_partida(
    p_fecha, 'Saldo inicial de ' || CASE p_cuenta_clave WHEN 'caja' THEN 'Caja' ELSE 'Bancos' END, 'saldo_inicial', NULL, p_usuario_id,
    jsonb_build_array(jsonb_build_object('cuenta_id', v_cuenta, 'debe', p_monto), jsonb_build_object('clave', 'capital', 'haber', p_monto))
  );
END;
$$;

-- ---------------------------------------------------------------------
-- Partida de una venta del POS (la llama crear_venta)
--   Pagada:    Caja            / Ventas + Impuesto por pagar
--   Pendiente: Cuentas x cobrar / Ventas + Impuesto por pagar
--   y siempre: Costo de ventas / Inventario
-- ---------------------------------------------------------------------
-- A qué cuenta entra el dinero según el método de pago (Semana 6, hallazgo 1 de las pruebas con usuarios).
-- Efectivo a Caja; tarjeta, transferencia y cheque a Bancos. Un método desconocido es un error.
CREATE OR REPLACE FUNCTION cuenta_metodo_pago(p_metodo VARCHAR)
RETURNS VARCHAR
LANGUAGE plpgsql IMMUTABLE
AS $$
BEGIN
  IF p_metodo = 'efectivo' THEN RETURN 'caja'; END IF;
  IF p_metodo IN ('tarjeta', 'transferencia', 'cheque') THEN RETURN 'bancos'; END IF;
  RAISE EXCEPTION 'El método de pago "%" no es válido.', COALESCE(p_metodo, '(vacío)');
END;
$$;

CREATE OR REPLACE FUNCTION contabilizar_venta(p_venta_id BIGINT)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  v        ventas%ROWTYPE;
  v_inicio DATE;
  v_fecha  DATE;
  v_costo  NUMERIC;
  v_lineas JSONB := '[]'::JSONB;
BEGIN
  SELECT contabilidad_inicio INTO v_inicio FROM configuracion_negocio WHERE id = 1;
  IF v_inicio IS NULL THEN RETURN NULL; END IF;     -- contabilidad sin iniciar: la venta se hace igual

  SELECT * INTO v FROM ventas WHERE id = p_venta_id;
  v_fecha := fecha_local(v.creado_en);
  IF v_fecha < v_inicio THEN RETURN NULL; END IF;

  SELECT COALESCE(SUM(ROUND(cantidad * costo_unitario, 2)), 0) INTO v_costo FROM detalle_venta WHERE venta_id = p_venta_id;

  IF v.total > 0 THEN
    -- Cobrada: entra a Caja o a Bancos según el método de pago. Pendiente: Cuentas por cobrar.
    v_lineas := v_lineas || jsonb_build_object('clave', CASE WHEN v.estado = 'C' THEN cuenta_metodo_pago(COALESCE(v.metodo_pago, 'efectivo')) ELSE 'cxc' END, 'debe', v.total);
    IF v.subtotal > 0 THEN v_lineas := v_lineas || jsonb_build_object('clave', 'ventas', 'haber', v.subtotal); END IF;
    -- El ISV, a la cuenta de cada tasa (Fase B1)
    v_lineas := v_lineas || COALESCE((SELECT jsonb_agg(jsonb_build_object('cuenta_id', i.cuenta_venta_id, 'haber', vi.monto) ORDER BY i.orden)
                                        FROM venta_impuestos vi JOIN impuestos i ON i.id = vi.impuesto_id WHERE vi.venta_id = v.id AND vi.monto > 0), '[]'::JSONB);
  END IF;
  IF v_costo > 0 THEN
    v_lineas := v_lineas || jsonb_build_object('clave', 'costo_ventas', 'debe', v_costo)
                         || jsonb_build_object('clave', 'inventario', 'haber', v_costo);
  END IF;

  IF jsonb_array_length(v_lineas) < 2 THEN RETURN NULL; END IF;
  RETURN crear_partida(v_fecha, 'Venta ' || v.numero_factura, 'venta', p_venta_id, v.usuario_id, v_lineas);
END;
$$;

-- ---------------------------------------------------------------------
-- Valor de las existencias (a costo) y saldo de una cuenta
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION valor_inventario()
RETURNS NUMERIC
LANGUAGE sql STABLE
AS $$
  SELECT COALESCE(SUM(ROUND(
           CASE WHEN EXISTS (SELECT 1 FROM variantes_producto v WHERE v.producto_id = p.id AND v.activo)
                THEN (SELECT COALESCE(SUM(v.stock), 0) FROM variantes_producto v WHERE v.producto_id = p.id AND v.activo)
                ELSE p.stock END * p.precio_compra, 2)), 0)
    FROM productos p
   WHERE NOT p.es_compuesto
$$;

-- Saldo con el signo natural: activos y gastos = Debe - Haber; el resto = Haber - Debe
CREATE OR REPLACE FUNCTION saldo_cuenta(p_clave VARCHAR)
RETURNS NUMERIC
LANGUAGE sql STABLE
AS $$
  SELECT COALESCE(SUM(CASE WHEN c.tipo IN ('activo', 'gasto') THEN l.debe - l.haber ELSE l.haber - l.debe END), 0)
    FROM plan_cuentas c JOIN partida_lineas l ON l.cuenta_id = c.id
   WHERE c.clave = p_clave
$$;

-- ---------------------------------------------------------------------
-- Inicio de la contabilidad: deja el estado de hoy como saldos de apertura
--   Inventario (a costo) + Cuentas por cobrar (ventas pendientes) = Capital
-- El dinero en Caja y Bancos arranca en cero: se registra el saldo inicial aparte.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION generar_apertura_contable(p_fecha DATE DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_inicio DATE;
  v_fecha  DATE;
  v_inv    NUMERIC;
  v_cxc    NUMERIC;
  v_lineas JSONB := '[]'::JSONB;
  v_pid    BIGINT;
BEGIN
  SELECT contabilidad_inicio INTO v_inicio FROM configuracion_negocio WHERE id = 1 FOR UPDATE;
  IF v_inicio IS NOT NULL THEN
    RETURN jsonb_build_object('ya_iniciada', TRUE, 'fecha', v_inicio);
  END IF;

  v_fecha := COALESCE(p_fecha, hoy_negocio());
  IF v_fecha > hoy_negocio() THEN RAISE EXCEPTION 'La fecha de inicio no puede ser futura.'; END IF;

  UPDATE configuracion_negocio SET contabilidad_inicio = v_fecha WHERE id = 1;

  v_inv := valor_inventario();
  SELECT COALESCE(SUM(total), 0) INTO v_cxc FROM ventas WHERE estado = 'P' AND NOT anulada;

  IF v_inv > 0 THEN v_lineas := v_lineas || jsonb_build_object('clave', 'inventario', 'debe', v_inv); END IF;
  IF v_cxc > 0 THEN v_lineas := v_lineas || jsonb_build_object('clave', 'cxc', 'debe', v_cxc); END IF;
  IF v_inv + v_cxc > 0 THEN
    v_lineas := v_lineas || jsonb_build_object('clave', 'capital', 'haber', v_inv + v_cxc);
    v_pid := crear_partida(v_fecha, 'Asiento de apertura', 'apertura', NULL, NULL, v_lineas);
  END IF;

  RETURN jsonb_build_object('ya_iniciada', FALSE, 'fecha', v_fecha, 'partida_id', v_pid, 'inventario', v_inv, 'cuentas_por_cobrar', v_cxc);
END;
$$;

-- Iguala el Inventario del libro con el valor real de las existencias.
-- p_contra = 'capital' (carga inicial de mercadería) o 'ajuste' (mermas y sobrantes: pasa por resultados)
CREATE OR REPLACE FUNCTION conciliar_inventario(p_usuario_id BIGINT, p_contra VARCHAR DEFAULT 'ajuste')
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_valor  NUMERIC := valor_inventario();
  v_saldo  NUMERIC := saldo_cuenta('inventario');
  v_dif    NUMERIC;
  v_contra VARCHAR;
  v_pid    BIGINT;
BEGIN
  v_contra := CASE p_contra WHEN 'capital' THEN 'capital' WHEN 'ajuste' THEN 'ajuste_inventario' END;
  IF v_contra IS NULL THEN RAISE EXCEPTION 'Elige si el ajuste va a capital o a resultados.'; END IF;

  v_dif := ROUND(v_valor - v_saldo, 2);
  IF v_dif = 0 THEN
    RETURN jsonb_build_object('diferencia', 0, 'valor_existencias', v_valor, 'saldo_libro', v_saldo);
  END IF;

  v_pid := crear_partida(
    hoy_negocio(),
    'Conciliación de inventario con existencias (' || CASE WHEN v_dif > 0 THEN 'sobrante' ELSE 'faltante' END || ')',
    'ajuste_inventario', NULL, p_usuario_id,
    CASE WHEN v_dif > 0
         THEN jsonb_build_array(jsonb_build_object('clave', 'inventario', 'debe', v_dif), jsonb_build_object('clave', v_contra, 'haber', v_dif))
         ELSE jsonb_build_array(jsonb_build_object('clave', v_contra, 'debe', -v_dif), jsonb_build_object('clave', 'inventario', 'haber', -v_dif))
    END
  );
  RETURN jsonb_build_object('diferencia', v_dif, 'valor_existencias', v_valor, 'saldo_libro', v_saldo, 'partida_id', v_pid);
END;
$$;
