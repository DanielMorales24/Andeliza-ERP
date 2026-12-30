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

-- Dos numeraciones:
--   * Fiscal, con el CAI del punto de emisión: 000-001-01-00000001 (Fase B1, Acuerdo 481-2017, art. 10).
--   * Interna, sin CAI: INT-000001.
-- Si el CAI está vencido, agotado o el punto no tiene uno, la factura fiscal se RECHAZA: el sistema nunca pasa
-- solo a un comprobante interno (docs/decisiones/010).

-- ---------------------------------------------------------------------
-- Los tres primeros grupos del número: establecimiento, punto de emisión y tipo de documento (000-001-01).
-- FOR KEY SHARE: mientras se emite, nadie puede cambiar esos códigos (el cambio espera a que termine).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prefijo_fiscal(p_punto BIGINT, p_tipo VARCHAR)
RETURNS VARCHAR
LANGUAGE plpgsql
AS $$
DECLARE
  v_prefijo VARCHAR;
BEGIN
  SELECT e.codigo || '-' || p.codigo || '-' || p_tipo INTO v_prefijo
    FROM puntos_emision p JOIN establecimientos e ON e.id = p.establecimiento_id
   WHERE p.id = p_punto
     FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El punto de emisión no existe.'; END IF;
  RETURN v_prefijo;
END;
$$;

CREATE OR REPLACE FUNCTION formato_numero_fiscal(p_prefijo VARCHAR, p_numero INT)
RETURNS VARCHAR
LANGUAGE sql IMMUTABLE
AS $$ SELECT p_prefijo || '-' || LPAD(p_numero::TEXT, 8, '0') $$;

-- ---------------------------------------------------------------------
-- 1) obtener_siguiente_numero_fiscal(punto, tipo)
-- Bloquea solo el CAI de ese punto y tipo: dos ventas del mismo punto se turnan, y otro punto no espera.
-- Si la venta falla, el rollback devuelve el número: no quedan huecos.
-- HINT 'configurar_facturacion': la pantalla ofrece ir a completar los datos (utils/errores.js).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION obtener_siguiente_numero_fiscal(p_punto BIGINT, p_tipo VARCHAR, OUT numero VARCHAR, OUT cai_id BIGINT)
LANGUAGE plpgsql
AS $$
DECLARE
  v          configuracion_fiscal%ROWTYPE;
  v_prefijo  VARCHAR := prefijo_fiscal(p_punto, p_tipo);
BEGIN
  SELECT * INTO v FROM configuracion_fiscal WHERE punto_emision_id = p_punto AND tipo_documento = p_tipo AND activo FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El punto de emisión % no tiene un CAI activo. Regístralo en Configuración, Facturación.', LEFT(v_prefijo, 7) USING HINT = 'configurar_facturacion';
  END IF;
  IF v.fecha_limite < hoy_negocio() THEN
    RAISE EXCEPTION 'La fecha límite de emisión del CAI (%) ya venció. Solicita uno nuevo al SAR y regístralo en Configuración, Facturación.', TO_CHAR(v.fecha_limite, 'DD/MM/YYYY') USING HINT = 'configurar_facturacion';
  END IF;
  IF v.numero_actual >= v.rango_fin THEN
    RAISE EXCEPTION 'Se agotó el rango autorizado del CAI (el último número es %). Solicita uno nuevo al SAR.', formato_numero_fiscal(v_prefijo, v.rango_fin) USING HINT = 'configurar_facturacion';
  END IF;

  UPDATE configuracion_fiscal SET numero_actual = v.numero_actual + 1 WHERE id = v.id;
  numero := formato_numero_fiscal(v_prefijo, v.numero_actual + 1);
  cai_id := v.id;
END;
$$;

-- ---------------------------------------------------------------------
-- 1a) obtener_siguiente_numero_fiscal(), sin argumentos: el formato anterior (CAI-00000001).
-- Solo la usa el código anterior a la Fase B1, con un CAI registrado sin punto de emisión.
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
  WHERE activo = TRUE AND punto_emision_id IS NULL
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


-- =====================================================================
-- El CAI: qué hace falta para activarlo y qué no se puede cambiar (Fase B1)
-- =====================================================================

-- Los datos del negocio que la factura tiene que llevar (art. 10.1) y le faltan: el nombre de cada columna.
-- La misma regla para rechazar un CAI y para la guía de Configuración, Facturación (utils/guiaFiscal.js).
CREATE OR REPLACE FUNCTION datos_fiscales_faltantes(n configuracion_negocio)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE
AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN COALESCE(btrim(n.razon_social), '') = '' THEN 'razon_social' END,
    CASE WHEN COALESCE(n.rtn, '') !~ '^[0-9]{14}$' THEN 'rtn' END,
    CASE WHEN COALESCE(btrim(n.direccion), '') = '' THEN 'direccion' END,
    CASE WHEN COALESCE(btrim(n.telefono), '') = '' THEN 'telefono' END,
    CASE WHEN COALESCE(btrim(n.correo), '') = '' THEN 'correo' END], NULL)
$$;

-- Lo mismo, escrito para la persona. NULL = no falta nada.
CREATE OR REPLACE FUNCTION faltantes_para_facturar(n configuracion_negocio)
RETURNS TEXT
LANGUAGE sql STABLE
AS $$
  WITH f AS (
    SELECT ARRAY(SELECT CASE d.clave WHEN 'razon_social' THEN 'la razón social' WHEN 'rtn' THEN 'el RTN de 14 dígitos'
                                     WHEN 'direccion' THEN 'la dirección' WHEN 'telefono' THEN 'el teléfono' ELSE 'el correo' END
                   FROM unnest(datos_fiscales_faltantes(n)) WITH ORDINALITY AS d(clave, orden) ORDER BY d.orden) AS lista
  )
  SELECT CASE cardinality(lista)
           WHEN 0 THEN NULL
           WHEN 1 THEN lista[1]
           ELSE array_to_string(lista[1:cardinality(lista) - 1], ', ') || ' y ' || lista[cardinality(lista)] END
    FROM f
$$;

CREATE OR REPLACE FUNCTION fn_configuracion_fiscal_reglas()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_usado   BOOLEAN;
  v_negocio configuracion_negocio%ROWTYPE;
  v_falta   TEXT;
  v_punto   RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_usado := OLD.punto_emision_id IS NOT NULL AND OLD.numero_actual >= OLD.primer_numero; END IF;
  IF TG_OP = 'DELETE' THEN
    IF v_usado THEN RAISE EXCEPTION 'Un CAI que ya tiene facturas no se borra: apágalo.'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.punto_emision_id IS NULL THEN RETURN NEW; END IF;       -- formato anterior: las reglas nuevas no lo tocan

  IF TG_OP = 'UPDATE' THEN
    IF NEW.numero_actual < OLD.numero_actual AND v_usado THEN
      RAISE EXCEPTION 'La numeración fiscal no retrocede: el último número usado es %.', OLD.numero_actual;
    END IF;
    IF v_usado AND (NEW.cai, NEW.rango_inicio, NEW.rango_fin, NEW.primer_numero, NEW.fecha_limite, NEW.punto_emision_id, NEW.tipo_documento)
        IS DISTINCT FROM (OLD.cai, OLD.rango_inicio, OLD.rango_fin, OLD.primer_numero, OLD.fecha_limite, OLD.punto_emision_id, OLD.tipo_documento) THEN
      RAISE EXCEPTION 'Este CAI ya tiene facturas: sus datos no se cambian. Si hay un error, apágalo y registra uno que siga desde el próximo número.';
    END IF;
  END IF;

  -- Al activarlo
  IF NEW.activo AND (TG_OP = 'INSERT' OR NOT OLD.activo) THEN
    SELECT * INTO v_negocio FROM configuracion_negocio WHERE id = 1;
    IF v_negocio.regimen_fiscal <> 'registrado' THEN
      RAISE EXCEPTION 'Solo un negocio registrado en el SAR puede usar un CAI. Cambia el régimen fiscal en Configuración, Facturación.';
    END IF;
    v_falta := faltantes_para_facturar(v_negocio);
    IF v_falta IS NOT NULL THEN
      RAISE EXCEPTION 'Para facturar con CAI, la factura tiene que llevar todos los datos del negocio. Falta % (Configuración, Negocio).', v_falta;
    END IF;
    IF NOT (SELECT activo FROM tipos_documento_fiscal WHERE codigo = NEW.tipo_documento) THEN
      RAISE EXCEPTION 'Ese tipo de documento todavía no se emite desde el sistema.';
    END IF;
    IF NEW.fecha_limite < hoy_negocio() THEN RAISE EXCEPTION 'La fecha límite del CAI ya venció: no se puede activar.'; END IF;
    IF NEW.numero_actual >= NEW.rango_fin THEN RAISE EXCEPTION 'El CAI ya usó todos los números de su rango: no se puede activar.'; END IF;
    SELECT p.activo AND e.activo AS activo, e.codigo || '-' || p.codigo AS prefijo INTO v_punto
      FROM puntos_emision p JOIN establecimientos e ON e.id = p.establecimiento_id WHERE p.id = NEW.punto_emision_id FOR SHARE;
    IF NOT v_punto.activo THEN RAISE EXCEPTION 'El punto de emisión % está inactivo: actívalo antes de darle un CAI.', v_punto.prefijo; END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_configuracion_fiscal_reglas BEFORE INSERT OR UPDATE OR DELETE ON configuracion_fiscal
  FOR EACH ROW EXECUTE FUNCTION fn_configuracion_fiscal_reglas();

-- Con un CAI activo, el negocio no puede quedarse sin un dato que la factura tiene que llevar, ni dejar de
-- estar registrado
CREATE OR REPLACE FUNCTION fn_negocio_datos_fiscales()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_falta TEXT := faltantes_para_facturar(NEW);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM configuracion_fiscal WHERE activo AND punto_emision_id IS NOT NULL) THEN RETURN NEW; END IF;
  IF NEW.regimen_fiscal <> 'registrado' THEN
    RAISE EXCEPTION 'El negocio tiene un CAI activo: apágalo antes de cambiar a «no registrado».';
  END IF;
  IF v_falta IS NOT NULL THEN
    RAISE EXCEPTION 'El negocio factura con CAI y la factura tiene que llevar todos sus datos. Falta %.', v_falta;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_negocio_datos_fiscales
  BEFORE UPDATE OF razon_social, rtn, direccion, telefono, correo, regimen_fiscal ON configuracion_negocio
  FOR EACH ROW EXECUTE FUNCTION fn_negocio_datos_fiscales();

-- =====================================================================
-- El documento fiscal (Fase B1): copia de todo lo que la factura tiene que decir, tal como era al emitirla
-- =====================================================================
CREATE OR REPLACE FUNCTION emitir_documento_fiscal(p_venta_id BIGINT, p_exoneracion JSONB DEFAULT NULL)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  v         ventas%ROWTYPE;
  f         configuracion_fiscal%ROWTYPE;
  n         configuracion_negocio%ROWTYPE;
  c         clientes%ROWTYPE;
  v_punto   RECORD;
  v_prefijo VARCHAR;
  v_id      BIGINT;
BEGIN
  SELECT * INTO v FROM ventas WHERE id = p_venta_id;
  SELECT * INTO f FROM configuracion_fiscal WHERE id = v.configuracion_fiscal_id;
  SELECT * INTO n FROM configuracion_negocio WHERE id = 1;
  SELECT * INTO c FROM clientes WHERE id = v.cliente_id;
  SELECT p.codigo, p.nombre, e.codigo AS est_codigo, e.nombre AS est_nombre, COALESCE(e.direccion, n.direccion) AS est_direccion INTO v_punto
    FROM puntos_emision p JOIN establecimientos e ON e.id = p.establecimiento_id WHERE p.id = v.punto_emision_id;
  v_prefijo := LEFT(v.numero_factura, 10);

  INSERT INTO documentos_fiscales (tipo_documento, numero, venta_id, configuracion_fiscal_id, punto_emision_id, cai, rango_desde, rango_hasta, fecha_limite,
                                   pie_legal, emisor, receptor_nombre, receptor_identificacion, receptor_direccion, exoneracion, emitido_en)
  VALUES (f.tipo_documento, v.numero_factura, v.id, f.id, v.punto_emision_id, f.cai,
          formato_numero_fiscal(v_prefijo, f.rango_inicio), formato_numero_fiscal(v_prefijo, f.rango_fin), f.fecha_limite, f.pie_legal,
          jsonb_build_object(
            'razon_social', n.razon_social, 'nombre_comercial', n.nombre, 'rtn', n.rtn, 'telefono', n.telefono, 'correo', n.correo,
            'direccion_casa_matriz', n.direccion,
            'establecimiento', jsonb_build_object('codigo', v_punto.est_codigo, 'nombre', v_punto.est_nombre, 'direccion', v_punto.est_direccion),
            'punto_emision', jsonb_build_object('codigo', v_punto.codigo, 'nombre', v_punto.nombre)),
          COALESCE(c.nombre, 'Consumidor final'), c.rtn, c.direccion, p_exoneracion, v.creado_en)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Una factura emitida no cambia. Solo se le agregan los datos de su transmisión electrónica.
CREATE OR REPLACE FUNCTION fn_documentos_fiscales_inmutables()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_transmision CONSTANT TEXT[] := ARRAY['estado_transmision', 'caee', 'firma', 'xml', 'transmitido_en', 'respuesta'];
BEGIN
  IF TG_OP = 'DELETE' OR (to_jsonb(NEW) - v_transmision) IS DISTINCT FROM (to_jsonb(OLD) - v_transmision) THEN
    RAISE EXCEPTION 'El documento fiscal % ya se emitió: no se modifica ni se borra. Si hay un error, anula la factura.', OLD.numero;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_documentos_fiscales_inmutables BEFORE UPDATE OR DELETE ON documentos_fiscales
  FOR EACH ROW EXECUTE FUNCTION fn_documentos_fiscales_inmutables();
