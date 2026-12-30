-- =====================================================================
-- funciones/12_impuestos.sql  |  Impuestos: tasa vigente, impuesto por defecto, desglose de la venta y régimen fiscal
--
-- Archivo REPETIBLE: lo aplica la herramienta de migraciones (db/migrar.js, ADR 006) cada vez que su
-- contenido cambia, y después repite db/seguridad.sql. Las tablas y los datos van en db/migrations.
-- =====================================================================

-- La tasa de un impuesto en una fecha (hoy, si no se dice). La que no es gravada no tiene parámetro: es 0.
CREATE OR REPLACE FUNCTION tasa_de_impuesto(p_impuesto_id BIGINT, p_fecha DATE DEFAULT NULL)
RETURNS NUMERIC
LANGUAGE sql STABLE
AS $$
  SELECT CASE WHEN parametro_tasa IS NULL THEN 0 ELSE parametro_numero(parametro_tasa, p_fecha) END FROM impuestos WHERE id = p_impuesto_id
$$;

-- El impuesto con que nace un producto (valor por defecto de productos.impuesto_id)
CREATE OR REPLACE FUNCTION impuesto_por_defecto()
RETURNS BIGINT
LANGUAGE sql STABLE
AS $$
  SELECT CASE WHEN n.regimen_fiscal = 'registrado'
              THEN COALESCE(n.impuesto_defecto_id, (SELECT id FROM impuestos WHERE clave = 'gravado_isv_general'))
              ELSE (SELECT id FROM impuestos WHERE clave = 'no_gravado') END
    FROM configuracion_negocio n WHERE n.id = 1
$$;

-- ---------------------------------------------------------------------
-- repartir(monto, pesos): divide un monto en proporción a los pesos, en centavos y sin perder ninguno. Los
-- centavos que sobran van a las partes con mayor residuo y, si empatan, a las primeras.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION repartir(p_monto NUMERIC, p_pesos NUMERIC[])
RETURNS NUMERIC[]
LANGUAGE sql IMMUTABLE
AS $$
  WITH t AS (SELECT ROUND(p_monto * 100) AS monto, ROUND(COALESCE(SUM(x), 0) * 100) AS total FROM unnest(p_pesos) x),
       p AS (SELECT o, CASE WHEN t.total = 0 THEN 1 ELSE ROUND(x * 100) END AS peso, CASE WHEN t.total = 0 THEN cardinality(p_pesos) ELSE t.total END AS total, t.monto
               FROM unnest(p_pesos) WITH ORDINALITY AS u(x, o), t),
       r AS (SELECT o, div(monto * peso, total) AS piso, mod(monto * peso, total) AS resto, monto FROM p),
       s AS (SELECT o, piso, ROW_NUMBER() OVER (ORDER BY resto DESC, o) AS puesto, monto - SUM(piso) OVER () AS falta FROM r)
  SELECT array_agg(ROUND((piso + CASE WHEN puesto <= falta THEN 1 ELSE 0 END) / 100, 2) ORDER BY o) FROM s
$$;

-- ---------------------------------------------------------------------
-- desglosar_venta(venta): el ISV de cada línea y el total por tasa (ADR 013)
-- crear_venta ya dejó en cada línea su impuesto y su tasa. El ISV se redondea UNA vez por tasa, sobre la suma,
-- y se reparte entre sus líneas. public/js/totales.js hace la misma cuenta para la caja y el servidor.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION desglosar_venta(p_venta_id BIGINT, p_incluido BOOLEAN)
RETURNS VOID
LANGUAGE sql
AS $$
  UPDATE detalle_venta d
     SET impuesto = r.isv, base = d.subtotal - CASE WHEN p_incluido THEN r.isv ELSE 0 END
    FROM (SELECT u.id, u.isv
            FROM (SELECT array_agg(id ORDER BY id) AS ids, array_agg(subtotal ORDER BY id) AS importes,
                         CASE WHEN p_incluido THEN SUM(subtotal) - ROUND(SUM(subtotal) / (1 + tasa), 2) ELSE ROUND(SUM(subtotal) * tasa, 2) END AS isv
                    FROM detalle_venta WHERE venta_id = p_venta_id GROUP BY impuesto_id, tasa) g,
                 LATERAL unnest(g.ids, repartir(g.isv, g.importes)) AS u(id, isv)) r
   WHERE d.id = r.id;
  INSERT INTO venta_impuestos (venta_id, impuesto_id, tasa, base, monto)
  SELECT venta_id, impuesto_id, tasa, SUM(base), SUM(impuesto) FROM detalle_venta WHERE venta_id = p_venta_id GROUP BY 1, 2, 3;
$$;

-- ---------------------------------------------------------------------
-- desglosar_venta_heredada(venta): para una venta que llegó con un solo ISV para todo (las anteriores a la
-- migración 15 y las que cobra el código publicado durante un despliegue). Reparte lo que se cobró, sin
-- recalcularlo; la tasa es la vigente que da ese ISV o, si ninguna lo da, la que resulta de dividirlo.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION desglosar_venta_heredada(p_venta_id BIGINT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v          ventas%ROWTYPE;
  v_impuesto BIGINT;
  v_tasa     NUMERIC := 0;
BEGIN
  SELECT * INTO v FROM ventas WHERE id = p_venta_id;
  IF v.impuesto > 0 THEN
    -- CASE: sin él, el planificador puede intentar convertir a número un parámetro que es «sí» o «no»
    SELECT i.id, t.tasa INTO v_impuesto, v_tasa
      FROM impuestos i
      JOIN parametros p ON p.clave = i.parametro_tasa AND NOT p.anulado AND daterange(p.vigente_desde, p.vigente_hasta, '[]') @> CURRENT_DATE,
           LATERAL (SELECT CASE WHEN jsonb_typeof(p.valor) = 'number' THEN (p.valor #>> '{}')::NUMERIC END AS tasa) t
     WHERE ROUND(v.subtotal * t.tasa, 2) = v.impuesto ORDER BY i.orden LIMIT 1;
    IF NOT FOUND THEN
      SELECT id, ROUND(v.impuesto / NULLIF(v.subtotal, 0), 4) INTO v_impuesto, v_tasa FROM impuestos WHERE clave = 'gravado_isv_general';
    END IF;
  END IF;

  UPDATE detalle_venta d
     SET impuesto_id = COALESCE(v_impuesto, p.impuesto_id), tasa = COALESCE(v_tasa, 0), base = r.base, impuesto = r.impuesto
    FROM (SELECT array_agg(id ORDER BY id) AS ids, array_agg(subtotal ORDER BY id) AS pesos FROM detalle_venta WHERE venta_id = p_venta_id) x,
         LATERAL unnest(x.ids, repartir(v.subtotal, x.pesos), repartir(v.impuesto, x.pesos)) AS r(id, base, impuesto),
         productos p
   WHERE d.id = r.id AND p.id = d.producto_id;
  INSERT INTO venta_impuestos (venta_id, impuesto_id, tasa, base, monto)
  SELECT venta_id, impuesto_id, tasa, SUM(base), SUM(impuesto) FROM detalle_venta WHERE venta_id = p_venta_id GROUP BY 1, 2, 3;
END;
$$;

-- ---------------------------------------------------------------------
-- Al confirmar: el desglose y el detalle suman exactamente lo que dice la venta
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_verificar_desglose_venta()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_id BIGINT := CASE WHEN TG_TABLE_NAME = 'ventas' THEN (to_jsonb(NEW) ->> 'id')::BIGINT ELSE (to_jsonb(COALESCE(NEW, OLD)) ->> 'venta_id')::BIGINT END;
  v    ventas%ROWTYPE;
BEGIN
  SELECT * INTO v FROM ventas WHERE id = v_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF (v.subtotal, v.impuesto) <> ALL (SELECT COALESCE(SUM(base), 0), COALESCE(SUM(monto), 0) FROM venta_impuestos WHERE venta_id = v_id)
     OR (v.subtotal, v.impuesto) <> ALL (SELECT COALESCE(SUM(base), 0), COALESCE(SUM(impuesto), 0) FROM detalle_venta WHERE venta_id = v_id) THEN
    RAISE EXCEPTION 'El desglose de impuestos de la venta % no suma lo que se cobró.', COALESCE(v.numero_factura, v_id::TEXT);
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_ventas_desglose ON ventas;
CREATE CONSTRAINT TRIGGER trg_ventas_desglose AFTER INSERT OR UPDATE OF subtotal, impuesto ON ventas
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_verificar_desglose_venta();
DROP TRIGGER IF EXISTS trg_venta_impuestos_desglose ON venta_impuestos;
CREATE CONSTRAINT TRIGGER trg_venta_impuestos_desglose AFTER INSERT OR UPDATE OR DELETE ON venta_impuestos
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_verificar_desglose_venta();
DROP TRIGGER IF EXISTS trg_detalle_venta_desglose ON detalle_venta;
CREATE CONSTRAINT TRIGGER trg_detalle_venta_desglose AFTER INSERT OR DELETE OR UPDATE OF base, impuesto ON detalle_venta
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_verificar_desglose_venta();

-- =====================================================================
-- Régimen fiscal (ADR 012): «no gravado» es lo único que usa un negocio no registrado, y nunca uno registrado
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_producto_impuesto()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_registrado BOOLEAN := (SELECT regimen_fiscal = 'registrado' FROM configuracion_negocio WHERE id = 1);
  v_impuesto   impuestos%ROWTYPE;
BEGIN
  SELECT * INTO v_impuesto FROM impuestos WHERE id = NEW.impuesto_id;
  IF v_registrado AND v_impuesto.tipo = 'no_gravado' THEN
    RAISE EXCEPTION 'El negocio está registrado en el SAR: «No gravado» no es un impuesto de producto. Si no lleva ISV, elige «Exento» o «Alícuota cero».';
  ELSIF NOT v_registrado AND v_impuesto.tipo <> 'no_gravado' THEN
    RAISE EXCEPTION 'El negocio no está registrado en el SAR: sus productos no llevan ISV. El régimen se cambia en Configuración, Facturación.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_productos_impuesto BEFORE INSERT OR UPDATE OF impuesto_id ON productos
  FOR EACH ROW EXECUTE FUNCTION fn_producto_impuesto();

-- Cambiar el régimen por fuera de cambiar_regimen_fiscal dejaría productos con un impuesto que no toca
CREATE OR REPLACE FUNCTION fn_verificar_regimen_fiscal()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  n configuracion_negocio%ROWTYPE;
BEGIN
  SELECT * INTO n FROM configuracion_negocio WHERE id = 1;
  IF EXISTS (SELECT 1 FROM productos p JOIN impuestos i ON i.id = p.impuesto_id WHERE (i.tipo = 'no_gravado') = (n.regimen_fiscal = 'registrado'))
     OR EXISTS (SELECT 1 FROM impuestos WHERE id = n.impuesto_defecto_id AND tipo = 'no_gravado') THEN
    RAISE EXCEPTION 'El régimen fiscal del negocio y los impuestos de sus productos no coinciden: el régimen se cambia en Configuración, Facturación.';
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_negocio_regimen ON configuracion_negocio;
CREATE CONSTRAINT TRIGGER trg_negocio_regimen AFTER UPDATE OF regimen_fiscal, impuesto_defecto_id ON configuracion_negocio
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_verificar_regimen_fiscal();

-- Cambia el régimen y el impuesto de TODOS los productos en una sola operación. Al registrarse se elige con qué
-- impuesto quedan; después se ajustan uno por uno los que no lo llevan. Las ventas ya hechas no cambian.
CREATE OR REPLACE FUNCTION cambiar_regimen_fiscal(p_regimen VARCHAR, p_impuesto VARCHAR, p_usuario_id BIGINT, p_ip TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_impuesto  impuestos%ROWTYPE;
  v_antes     VARCHAR;
  v_productos INT;
BEGIN
  IF p_regimen IS NULL OR p_regimen NOT IN ('registrado', 'no_registrado') THEN RAISE EXCEPTION 'El régimen fiscal no es válido.'; END IF;
  -- Nadie crea ni vende un producto mientras cambian todos
  LOCK TABLE productos IN SHARE ROW EXCLUSIVE MODE;
  SELECT regimen_fiscal INTO v_antes FROM configuracion_negocio WHERE id = 1 FOR UPDATE;
  IF v_antes = p_regimen THEN RAISE EXCEPTION 'El negocio ya está como %.', CASE p_regimen WHEN 'registrado' THEN 'registrado' ELSE 'no registrado' END; END IF;

  SELECT * INTO v_impuesto FROM impuestos
   WHERE clave = CASE WHEN p_regimen = 'registrado' THEN p_impuesto ELSE 'no_gravado' END AND activo AND (p_regimen = 'no_registrado' OR tipo <> 'no_gravado');
  IF NOT FOUND THEN RAISE EXCEPTION 'Elige con qué impuesto quedan los productos.'; END IF;

  UPDATE configuracion_negocio
     SET regimen_fiscal = p_regimen, impuesto_defecto_id = CASE WHEN p_regimen = 'registrado' THEN v_impuesto.id END,
         tasa_impuesto = tasa_de_impuesto(v_impuesto.id)      -- la lee el código anterior a la Fase B1
   WHERE id = 1;
  UPDATE productos SET impuesto_id = v_impuesto.id;
  GET DIAGNOSTICS v_productos = ROW_COUNT;

  PERFORM registrar_auditoria(p_usuario_id, 'cambiar_regimen_fiscal', 'configuracion_negocio', 1,
    CASE p_regimen WHEN 'registrado' THEN 'Registró el negocio en el SAR' ELSE 'Cambió el negocio a no registrado en el SAR' END
      || ': ' || v_productos || ' productos pasaron a «' || v_impuesto.nombre || '»',
    jsonb_build_object('antes', v_antes, 'regimen', p_regimen, 'impuesto', v_impuesto.clave, 'productos', v_productos), p_ip);
  RETURN jsonb_build_object('regimen', p_regimen, 'impuesto', v_impuesto.clave, 'productos', v_productos);
END;
$$;
