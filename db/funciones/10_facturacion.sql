-- =====================================================================
-- funciones/10_facturacion.sql  |  Numeración de comprobantes: fiscal (CAI) e interna
--
-- Archivo REPETIBLE: lo aplica la herramienta de migraciones (db/migrar.js, ADR 006) cada vez que su
-- contenido cambia, y después repite db/seguridad.sql. Todo es CREATE OR REPLACE. Reglas:
--   - Una función que se elimina, o cuya firma o tipo de retorno cambia, necesita su DROP en una migración
--     versionada (o un DROP FUNCTION IF EXISTS aquí mismo, antes de crearla otra vez).
--   - Las tablas, columnas y datos nunca van aquí: van en db/migrations.
-- Antes de la Fase A todas las funciones vivían en db/functions.sql; se dividieron por módulo sin cambiar
-- ninguna definición (docs/evidencias/fase-a/funciones-antes-despues.txt).
-- =====================================================================

-- Facturación en dos modos:
--   * Con configuracion_fiscal activa -> número fiscal con CAI (SAR)
--   * Sin configuración fiscal activa -> número interno INT-000001, sin bloquear
-- Si hay configuración activa pero está vencida o sin números, se BLOQUEA
-- a propósito (no se emiten comprobantes internos por error con un CAI vigente).

-- ---------------------------------------------------------------------
-- 1) obtener_siguiente_numero_fiscal()
-- Bloquea la fila fiscal activa, valida fecha y rango, incrementa y
-- devuelve el número listo para imprimir: CAI-00000001
-- Si algo falla lanza EXCEPTION con un mensaje que se puede mostrar tal cual.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION obtener_siguiente_numero_fiscal()
RETURNS VARCHAR
LANGUAGE plpgsql
AS $$
DECLARE
  v_config     configuracion_fiscal%ROWTYPE;
  v_siguiente  INT;
BEGIN
  SELECT * INTO v_config
  FROM configuracion_fiscal
  WHERE activo = TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No hay configuración fiscal activa. Configúrala en Configuración > Parámetros fiscales.';
  END IF;

  -- Fecha de Honduras (hoy_negocio), no la de la sesión: en Supabase la sesión está en UTC y, desde las
  -- 6 p. m., CURRENT_DATE ya es mañana (un CAI que vence hoy se bloqueaba 6 horas antes). Fase A.
  IF v_config.fecha_limite < hoy_negocio() THEN
    RAISE EXCEPTION 'La fecha límite de emisión (%) ya venció. Solicita un nuevo CAI.', v_config.fecha_limite;
  END IF;

  IF v_config.numero_actual >= v_config.rango_fin THEN
    RAISE EXCEPTION 'Se agotó el rango de numeración fiscal (último número: %).', v_config.rango_fin;
  END IF;

  v_siguiente := v_config.numero_actual + 1;

  UPDATE configuracion_fiscal SET numero_actual = v_siguiente WHERE id = v_config.id;

  RETURN v_config.cai || '-' || LPAD(v_siguiente::TEXT, 8, '0');
END;
$$;


-- ---------------------------------------------------------------------
-- 1b) obtener_siguiente_numero_interno()
-- Número secuencial para negocios sin SAR: INT-000001, INT-000002...
-- El UPDATE bloquea la fila, así dos ventas simultáneas no repiten número.
-- Si la venta falla, el rollback devuelve el número (no quedan huecos).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION obtener_siguiente_numero_interno()
RETURNS VARCHAR
LANGUAGE plpgsql
AS $$
DECLARE
  v_prefijo  VARCHAR;
  v_numero   INT;
BEGIN
  UPDATE configuracion_negocio
     SET numero_factura_interna = numero_factura_interna + 1
   WHERE id = 1
  RETURNING prefijo_factura_interna, numero_factura_interna INTO v_prefijo, v_numero;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Falta la fila de configuracion_negocio (id = 1).';
  END IF;

  RETURN v_prefijo || '-' || CASE WHEN v_numero < 1000000 THEN LPAD(v_numero::TEXT, 6, '0') ELSE v_numero::TEXT END;
END;
$$;
