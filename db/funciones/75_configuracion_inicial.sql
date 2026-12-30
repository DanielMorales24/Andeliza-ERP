-- =====================================================================
-- funciones/75_configuracion_inicial.sql  |  Cierre del asistente de configuración inicial
--
-- Archivo REPETIBLE: lo aplica la herramienta de migraciones (db/migrar.js, ADR 006) cada vez que su
-- contenido cambia, y después repite db/seguridad.sql. Todo es CREATE OR REPLACE.
-- La función nació en la migración 07 (Fase 6.5). Pasó aquí en la Fase B1, al cambiar una regla: el RTN solo se
-- exige a un negocio registrado en el SAR (ADR 014).
-- =====================================================================

-- La regla vive en la base para que no se pueda saltar con una petición armada a mano: sin los datos esenciales, el
-- asistente no se da por completado.
CREATE OR REPLACE FUNCTION completar_onboarding(p_usuario_id BIGINT, p_ip TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v           configuracion_negocio%ROWTYPE;
  v_pendiente BOOLEAN;
BEGIN
  SELECT * INTO v FROM configuracion_negocio WHERE id = 1 FOR UPDATE;
  IF v.onboarding_completado THEN
    RETURN jsonb_build_object('ok', TRUE, 'ya_estaba', TRUE);
  END IF;

  SELECT onboarding_pendiente INTO v_pendiente FROM usuarios WHERE id = p_usuario_id AND activo;
  IF NOT COALESCE(v_pendiente, FALSE) THEN
    RAISE EXCEPTION 'Esta cuenta no tiene pendiente la configuración inicial.';
  END IF;
  IF COALESCE(btrim(v.direccion), '') = '' OR COALESCE(btrim(v.telefono), '') = '' OR COALESCE(btrim(v.correo), '') = '' THEN
    RAISE EXCEPTION 'Faltan los datos del negocio: dirección, teléfono y correo.';
  END IF;
  IF v.regimen_fiscal = 'registrado' AND COALESCE(btrim(v.rtn), '') = '' THEN
    RAISE EXCEPTION 'Falta el RTN: lo necesita un negocio registrado en el SAR.';
  END IF;
  IF COALESCE(btrim(v.logo_url), '') = '' OR v.logo_url = '/img/logo.png' THEN
    RAISE EXCEPTION 'Falta subir el logo del negocio.';
  END IF;
  IF v.onboarding_paso < 5 THEN
    RAISE EXCEPTION 'Falta elegir la paleta de colores.';
  END IF;

  UPDATE configuracion_negocio
     SET onboarding_completado = TRUE, onboarding_completado_en = NOW(), onboarding_paso = 6
   WHERE id = 1;
  UPDATE usuarios SET onboarding_pendiente = FALSE WHERE onboarding_pendiente;
  PERFORM registrar_auditoria(p_usuario_id, 'completar_onboarding', 'configuracion_negocio', 1,
                              'Completó la configuración inicial del negocio', NULL, p_ip);
  RETURN jsonb_build_object('ok', TRUE, 'ya_estaba', FALSE);
END;
$$;
