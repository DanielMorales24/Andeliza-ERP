-- =====================================================================
-- funciones/05_parametros.sql  |  Parámetros legales y del negocio con historial (Fase A, ADR 007)
--
-- Archivo REPETIBLE: lo aplica la herramienta de migraciones (db/migrar.js, ADR 006) cada vez que su
-- contenido cambia, y después repite db/seguridad.sql. Todo es CREATE OR REPLACE. Reglas:
--   - Una función que se elimina, o cuya firma o tipo de retorno cambia, necesita su DROP en una migración
--     versionada (o un DROP FUNCTION IF EXISTS aquí mismo, antes de crearla otra vez).
--   - Las tablas, columnas y datos nunca van aquí: van en db/migrations.
-- Las tablas están en db/migrations/12_fase_a_parametros.sql.
--
-- Cómo se usa desde otro módulo (por ejemplo, la venta en la fase B1):
--   v_tasa := parametro_numero('impuestos.isv_general', v_fecha_documento);
--   ... y el documento guarda v_tasa en su detalle: cambiar el parámetro no altera lo emitido.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Valor vigente de un parámetro en una fecha (por defecto, hoy en Honduras). Si no hay, avisa qué falta.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION parametro_vigente(p_clave VARCHAR, p_fecha DATE DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE
AS $$
DECLARE
  v_fecha DATE := COALESCE(p_fecha, hoy_negocio());
  v_valor JSONB;
  v_nombre TEXT;
BEGIN
  SELECT valor INTO v_valor
    FROM parametros
   WHERE clave = p_clave AND NOT anulado
     AND vigente_desde <= v_fecha AND (vigente_hasta IS NULL OR vigente_hasta >= v_fecha);
  IF FOUND THEN
    RETURN v_valor;
  END IF;
  SELECT nombre INTO v_nombre FROM parametros_definicion WHERE clave = p_clave;
  IF v_nombre IS NULL THEN
    RAISE EXCEPTION 'No existe el parámetro "%".', p_clave;
  END IF;
  RAISE EXCEPTION 'No hay un valor vigente de «%» para el %. Regístralo en Configuración, Parámetros.', v_nombre, to_char(v_fecha, 'DD/MM/YYYY');
END;
$$;

-- El mismo valor, como número (porcentajes, montos, enteros y días)
CREATE OR REPLACE FUNCTION parametro_numero(p_clave VARCHAR, p_fecha DATE DEFAULT NULL)
RETURNS NUMERIC
LANGUAGE sql STABLE
AS $$
  SELECT (parametro_vigente(p_clave, p_fecha) #>> '{}')::NUMERIC
$$;

-- ---------------------------------------------------------------------
-- Registrar un valor nuevo desde una fecha. El valor que cubría esa fecha se cierra el día anterior; si
-- había otro valor más adelante, el nuevo dura hasta el día antes de ese. Así nunca hay huecos ni traslapes
-- que no se hayan pedido. Devuelve el id del valor nuevo.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION registrar_parametro(
  p_clave VARCHAR, p_valor JSONB, p_vigente_desde DATE, p_fuente TEXT, p_notas TEXT, p_usuario_id BIGINT
)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  d          parametros_definicion%ROWTYPE;
  v_actual   parametros%ROWTYPE;
  v_siguiente DATE;
  v_hasta    DATE;
  v_numero   NUMERIC;
  v_id       BIGINT;
  v_fuente   TEXT := NULLIF(btrim(COALESCE(p_fuente, '')), '');
BEGIN
  SELECT * INTO d FROM parametros_definicion WHERE clave = p_clave;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe el parámetro "%".', p_clave;
  END IF;
  IF NOT d.editable THEN
    RAISE EXCEPTION 'El parámetro «%» no se puede cambiar desde la aplicación.', d.nombre;
  END IF;
  IF p_vigente_desde IS NULL THEN
    RAISE EXCEPTION 'Indica desde qué fecha rige el valor nuevo.';
  END IF;
  IF p_valor IS NULL OR jsonb_typeof(p_valor) = 'null' THEN
    RAISE EXCEPTION 'Indica el valor de «%».', d.nombre;
  END IF;
  IF d.ambito = 'legal' AND (v_fuente IS NULL OR length(v_fuente) < 5) THEN
    RAISE EXCEPTION 'Un parámetro legal necesita su fuente: el acuerdo, el decreto o el artículo que fija el valor.';
  END IF;

  -- El valor tiene que ser del tipo que dice la definición, y estar dentro de su rango
  IF d.tipo_valor IN ('porcentaje', 'monto', 'entero', 'dias') THEN
    IF jsonb_typeof(p_valor) <> 'number' THEN
      RAISE EXCEPTION 'El valor de «%» debe ser un número.', d.nombre;
    END IF;
    v_numero := (p_valor #>> '{}')::NUMERIC;
    IF d.tipo_valor IN ('entero', 'dias') AND v_numero <> trunc(v_numero) THEN
      RAISE EXCEPTION 'El valor de «%» debe ser un número entero.', d.nombre;
    END IF;
    IF d.valor_minimo IS NOT NULL AND v_numero < d.valor_minimo THEN
      RAISE EXCEPTION 'El valor de «%» no puede ser menor que %.', d.nombre, d.valor_minimo;
    END IF;
    IF d.valor_maximo IS NOT NULL AND v_numero > d.valor_maximo THEN
      RAISE EXCEPTION 'El valor de «%» no puede ser mayor que %.', d.nombre, d.valor_maximo;
    END IF;
  ELSIF d.tipo_valor = 'booleano' AND jsonb_typeof(p_valor) <> 'boolean' THEN
    RAISE EXCEPTION 'El valor de «%» debe ser sí o no.', d.nombre;
  ELSIF d.tipo_valor = 'texto' AND (jsonb_typeof(p_valor) <> 'string' OR btrim(p_valor #>> '{}') = '') THEN
    RAISE EXCEPTION 'El valor de «%» debe ser un texto.', d.nombre;
  ELSIF d.tipo_valor = 'tabla' AND jsonb_typeof(p_valor) NOT IN ('array', 'object') THEN
    RAISE EXCEPTION 'El valor de «%» debe ser una tabla.', d.nombre;
  END IF;

  -- Una corrida a la vez por clave: dos personas registrando a la vez no pueden dejar traslapes
  PERFORM pg_advisory_xact_lock(hashtext('andeliza.parametro:' || p_clave));
  PERFORM set_config('andeliza.parametros', 'si', TRUE);

  SELECT * INTO v_actual FROM parametros
   WHERE clave = p_clave AND NOT anulado
     AND vigente_desde <= p_vigente_desde AND (vigente_hasta IS NULL OR vigente_hasta >= p_vigente_desde)
   FOR UPDATE;

  IF FOUND THEN
    IF v_actual.vigente_desde = p_vigente_desde THEN
      RAISE EXCEPTION 'Ya hay un valor de «%» que empieza el %. Si fue un error, anúlalo primero y registra el correcto.', d.nombre, to_char(p_vigente_desde, 'DD/MM/YYYY');
    END IF;
    v_hasta := v_actual.vigente_hasta;                     -- el nuevo hereda el final del que cubría la fecha
    UPDATE parametros SET vigente_hasta = p_vigente_desde - 1 WHERE id = v_actual.id;
  ELSE
    SELECT MIN(vigente_desde) INTO v_siguiente FROM parametros
     WHERE clave = p_clave AND NOT anulado AND vigente_desde > p_vigente_desde;
    v_hasta := v_siguiente - 1;                             -- NULL si no hay ninguno después: queda vigente
  END IF;

  INSERT INTO parametros (clave, valor, fuente, vigente_desde, vigente_hasta, notas, registrado_por)
  VALUES (p_clave, p_valor, v_fuente, p_vigente_desde, v_hasta, NULLIF(btrim(COALESCE(p_notas, '')), ''), p_usuario_id)
  RETURNING id INTO v_id;

  PERFORM set_config('andeliza.parametros', '', TRUE);
  PERFORM registrar_auditoria(p_usuario_id, 'registrar_parametro', 'parametros', v_id,
    'Registró «' || d.nombre || '» = ' || (p_valor #>> '{}') || ' desde el ' || to_char(p_vigente_desde, 'DD/MM/YYYY'),
    jsonb_build_object('clave', p_clave, 'valor', p_valor, 'vigente_desde', p_vigente_desde, 'vigente_hasta', v_hasta,
                       'fuente', v_fuente, 'cerro_id', v_actual.id),
    NULL);
  RETURN v_id;
END;
$$;

-- ---------------------------------------------------------------------
-- Anular un valor registrado por error. El valor anterior (el que terminaba justo el día antes) vuelve a
-- cubrir el período del anulado, para que no quede un hueco. Nunca se borra nada (ADR 003).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION anular_parametro(p_id BIGINT, p_motivo TEXT, p_usuario_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v        parametros%ROWTYPE;
  v_nombre TEXT;
  v_previo BIGINT;
  v_motivo TEXT := NULLIF(btrim(COALESCE(p_motivo, '')), '');
BEGIN
  IF v_motivo IS NULL OR length(v_motivo) < 5 THEN
    RAISE EXCEPTION 'Escribe el motivo de la anulación (al menos 5 caracteres).';
  END IF;
  SELECT * INTO v FROM parametros WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe ese valor de parámetro.';
  END IF;
  IF v.anulado THEN
    RAISE EXCEPTION 'Ese valor ya estaba anulado.';
  END IF;
  SELECT nombre INTO v_nombre FROM parametros_definicion WHERE clave = v.clave;

  PERFORM pg_advisory_xact_lock(hashtext('andeliza.parametro:' || v.clave));
  PERFORM set_config('andeliza.parametros', 'si', TRUE);

  UPDATE parametros SET anulado = TRUE, anulado_motivo = v_motivo, anulado_por = p_usuario_id, anulado_en = NOW()
   WHERE id = p_id;
  UPDATE parametros SET vigente_hasta = v.vigente_hasta
   WHERE clave = v.clave AND NOT anulado AND vigente_hasta = v.vigente_desde - 1
  RETURNING id INTO v_previo;

  PERFORM set_config('andeliza.parametros', '', TRUE);
  PERFORM registrar_auditoria(p_usuario_id, 'anular_parametro', 'parametros', p_id,
    'Anuló «' || v_nombre || '» = ' || (v.valor #>> '{}') || ' desde el ' || to_char(v.vigente_desde, 'DD/MM/YYYY') || ': ' || v_motivo,
    jsonb_build_object('clave', v.clave, 'valor', v.valor, 'motivo', v_motivo, 'reabrio_id', v_previo),
    NULL);
  RETURN jsonb_build_object('id', p_id, 'reabrio_id', v_previo);
END;
$$;
