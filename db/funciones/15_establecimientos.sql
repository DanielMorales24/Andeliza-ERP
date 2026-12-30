-- =====================================================================
-- funciones/15_establecimientos.sql  |  Reglas de los establecimientos y puntos de emisión (Fase B1)
--
-- Archivo REPETIBLE (db/migrar.js, ADR 006): se aplica cada vez que cambia. Las tablas están en la migración 13.
-- CREATE OR REPLACE TRIGGER no bloquea las lecturas de la tabla, a diferencia de borrarlo y crearlo.
-- =====================================================================

-- Un establecimiento: su dirección, y cuándo no se puede desactivar o borrar
CREATE OR REPLACE FUNCTION fn_establecimientos_reglas()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM puntos_emision WHERE establecimiento_id = OLD.id) THEN
      RAISE EXCEPTION 'El establecimiento % tiene puntos de emisión: bórralos primero o desactívalo.', OLD.codigo;
    END IF;
    RETURN OLD;
  END IF;

  NEW.direccion := NULLIF(btrim(NEW.direccion), '');
  IF NEW.codigo = '000' AND NEW.direccion IS NOT NULL THEN
    RAISE EXCEPTION 'La casa matriz usa la dirección de Datos del negocio: cámbiala allí.';
  END IF;
  IF NEW.codigo <> '000' AND NEW.direccion IS NULL THEN
    RAISE EXCEPTION 'El establecimiento % necesita su dirección: se imprime en sus facturas.', NEW.codigo;
  END IF;

  IF TG_OP = 'INSERT' THEN RETURN NEW; END IF;

  -- El código es parte del número de las facturas que ya se emitieron
  IF NEW.codigo <> OLD.codigo AND EXISTS (
    SELECT 1 FROM documentos_fiscales d JOIN puntos_emision p ON p.id = d.punto_emision_id WHERE p.establecimiento_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'El establecimiento % ya tiene facturas: su código no se cambia.', OLD.codigo;
  END IF;
  IF OLD.activo AND NOT NEW.activo THEN
    IF EXISTS (SELECT 1 FROM configuracion_negocio n JOIN puntos_emision p ON p.id = n.punto_emision_id WHERE p.establecimiento_id = NEW.id) THEN
      RAISE EXCEPTION 'El establecimiento % tiene el punto de emisión predeterminado: elige otro antes de desactivarlo.', NEW.codigo;
    END IF;
    IF EXISTS (SELECT 1 FROM configuracion_fiscal f JOIN puntos_emision p ON p.id = f.punto_emision_id WHERE f.activo AND p.establecimiento_id = NEW.id) THEN
      RAISE EXCEPTION 'El establecimiento % tiene un CAI activo: apágalo antes de desactivarlo.', NEW.codigo;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_establecimientos_reglas BEFORE INSERT OR UPDATE OR DELETE ON establecimientos
  FOR EACH ROW EXECUTE FUNCTION fn_establecimientos_reglas();

-- Un punto de emisión: el predeterminado no se desactiva ni se borra
CREATE OR REPLACE FUNCTION fn_puntos_emision_reglas()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_predeterminado BOOLEAN := EXISTS (SELECT 1 FROM configuracion_negocio WHERE punto_emision_id = OLD.id);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF v_predeterminado THEN
      RAISE EXCEPTION 'El punto de emisión % es el predeterminado: elige otro antes de borrarlo.', OLD.codigo;
    END IF;
    IF EXISTS (SELECT 1 FROM ventas WHERE punto_emision_id = OLD.id) OR EXISTS (SELECT 1 FROM configuracion_fiscal WHERE punto_emision_id = OLD.id) THEN
      RAISE EXCEPTION 'El punto de emisión % ya se usó: no se borra, desactívalo.', OLD.codigo;
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.establecimiento_id <> OLD.establecimiento_id THEN
    RAISE EXCEPTION 'Un punto de emisión no se muda de establecimiento: crea otro en el establecimiento nuevo.';
  END IF;
  IF NEW.codigo <> OLD.codigo AND EXISTS (SELECT 1 FROM documentos_fiscales WHERE punto_emision_id = OLD.id) THEN
    RAISE EXCEPTION 'El punto de emisión % ya tiene facturas: su código no se cambia.', OLD.codigo;
  END IF;
  IF OLD.activo AND NOT NEW.activo THEN
    IF v_predeterminado THEN
      RAISE EXCEPTION 'El punto de emisión % es el predeterminado: elige otro antes de desactivarlo.', NEW.codigo;
    END IF;
    IF EXISTS (SELECT 1 FROM configuracion_fiscal WHERE punto_emision_id = NEW.id AND activo) THEN
      RAISE EXCEPTION 'El punto de emisión % tiene un CAI activo: apágalo antes de desactivarlo.', NEW.codigo;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_puntos_emision_reglas BEFORE UPDATE OR DELETE ON puntos_emision
  FOR EACH ROW EXECUTE FUNCTION fn_puntos_emision_reglas();

-- El predeterminado siempre es un punto con el que se puede facturar. FOR SHARE espera a quien lo esté
-- desactivando en ese momento, y hace esperar a quien lo intente después.
CREATE OR REPLACE FUNCTION fn_negocio_punto_predeterminado()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_activo BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.punto_emision_id IS NULL THEN
    SELECT MIN(id) INTO NEW.punto_emision_id FROM puntos_emision;
  END IF;
  SELECT p.activo AND e.activo INTO v_activo
    FROM puntos_emision p JOIN establecimientos e ON e.id = p.establecimiento_id
   WHERE p.id = NEW.punto_emision_id
     FOR SHARE;
  IF NOT v_activo THEN
    RAISE EXCEPTION 'Ese punto de emisión está inactivo, o lo está su establecimiento: actívalo antes de elegirlo.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_negocio_punto_predeterminado BEFORE INSERT OR UPDATE OF punto_emision_id ON configuracion_negocio
  FOR EACH ROW EXECUTE FUNCTION fn_negocio_punto_predeterminado();
