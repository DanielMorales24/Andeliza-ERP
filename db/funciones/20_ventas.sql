-- =====================================================================
-- funciones/20_ventas.sql  |  Venta (crear_venta) y anulación de ventas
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
-- 2) crear_venta(...)
-- Inserta venta + detalle y descuenta stock: del producto, de la variante
-- o de los componentes si es kit. Todo en una sola transacción: si algo
-- falla, no queda nada a medias.
--
-- p_numero_factura es opcional: si no lo mandas, la función toma el número
-- aquí adentro: fiscal (CAI) si hay configuracion_fiscal activa, interno
-- (INT-000001) si no la hay. Así, si la venta falla (ej. stock insuficiente),
-- el número NO se pierde, porque el rollback lo devuelve.
--
-- p_items = [
--   {"producto_id": 1, "cantidad": 2, "precio_unitario": 150},
--   {"producto_id": 7, "variante_id": 31, "cantidad": 1}
-- ]
-- precio_unitario es opcional (si falta, usa precio_venta del producto).
-- variante_id es obligatorio si el producto tiene variantes activas, y
-- no se acepta si no las tiene. Los kits solo admiten componentes sin variantes.
-- p_estado: 'P' pendiente (default) o 'C' pagada.
--
-- Desde Node:
--   const { rows } = await pool.query(
--     'SELECT crear_venta($1,$2,$3::jsonb,$4,$5,$6) AS resultado',
--     [clienteId, usuarioId, JSON.stringify(items), subtotal, impuesto, total]);
--   rows[0].resultado  ->  { venta_id, numero_factura, tipo_documento }
-- ---------------------------------------------------------------------
-- Semana 6: crear_venta recibe el método de pago (parámetro nuevo, al final y con valor por defecto, para que
-- las llamadas anteriores sigan funcionando). Se elimina la firma vieja para que no queden dos versiones.
-- Fase B1: p_opciones, igual, al final y con valor por defecto. Claves:
--   tipo_documento     'fiscal' o 'interno'. Sin ella: fiscal si el negocio tiene un CAI activo, interno si no.
--   punto_emision_id   sin ella, el punto predeterminado del negocio.
--   exoneracion        {orden_compra, constancia, registro_sag}: comprador exonerado del ISV (art. 11.4).
-- Con p_opciones la base recalcula el ISV de cada línea y rechaza un total que no coincida. Sin p_opciones es
-- la llamada del código anterior a la Fase B1: se respetan sus totales y el ISV se reparte entre las líneas.
DROP FUNCTION IF EXISTS crear_venta(BIGINT, BIGINT, JSONB, NUMERIC, NUMERIC, NUMERIC, VARCHAR, VARCHAR);
DROP FUNCTION IF EXISTS crear_venta(BIGINT, BIGINT, JSONB, NUMERIC, NUMERIC, NUMERIC, VARCHAR, VARCHAR, VARCHAR);

-- Bloquea en orden de id los productos de una operación (y los componentes de sus kits). Todas las que mueven
-- existencias lo hacen antes de tocar nada: si dos llevan los mismos productos en distinto orden, una espera a
-- la otra en vez de trabarse las dos (deadlock).
CREATE OR REPLACE FUNCTION bloquear_productos(p_ids BIGINT[])
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM 1 FROM productos
    WHERE id = ANY(p_ids) OR id IN (SELECT producto_hijo_id FROM componentes_producto WHERE producto_padre_id = ANY(p_ids))
    ORDER BY id
      FOR UPDATE;
END;
$$;

CREATE OR REPLACE FUNCTION crear_venta(
  p_cliente_id      BIGINT,
  p_usuario_id      BIGINT,
  p_items           JSONB,
  p_subtotal        NUMERIC,
  p_impuesto        NUMERIC,
  p_total           NUMERIC,
  p_numero_factura  VARCHAR DEFAULT NULL,
  p_estado          VARCHAR DEFAULT 'P',
  p_metodo_pago     VARCHAR DEFAULT NULL,  -- efectivo | tarjeta | transferencia | cheque (solo ventas cobradas)
  p_opciones        JSONB   DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_venta_id     BIGINT;
  v_factura      VARCHAR;
  v_item         JSONB;
  v_prod         productos%ROWTYPE;
  v_var          variantes_producto%ROWTYPE;
  v_comp         RECORD;
  v_cantidad     NUMERIC;
  v_precio       NUMERIC;
  v_variante_id  BIGINT;
  v_tipo         VARCHAR;
  v_costo_unit   NUMERIC;
  v_metodo       VARCHAR;
  v_consumo      JSONB;     -- lo que un kit descontó de cada componente (para poder anular la venta con exactitud)
  v_punto        BIGINT;
  v_cai_id       BIGINT;
  v_cai_viejo    BOOLEAN := FALSE;   -- CAI registrado por el código anterior, sin punto de emisión
  v_hay_cai      BOOLEAN;
  v_negocio      configuracion_negocio%ROWTYPE;
  v_incluido     BOOLEAN := FALSE;
  v_exoneracion  JSONB;
  v_exonerado    BIGINT;
  v_cobra_isv    BOOLEAN;
  v_impuesto_id  BIGINT;
  v_tasa         NUMERIC;
  v_tope         NUMERIC;
  v_suma         RECORD;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La venta no tiene productos.';
  END IF;

  -- La partida contable de la venta tiene que cuadrar: subtotal + impuesto = total
  IF ROUND(COALESCE(p_subtotal, 0) + COALESCE(p_impuesto, 0), 2) <> ROUND(COALESCE(p_total, 0), 2) THEN
    RAISE EXCEPTION 'Los totales de la venta no cuadran: subtotal + impuesto debe ser igual al total.';
  END IF;

  -- Método de pago: solo en ventas cobradas. Sin método se asume efectivo (lo que el sistema hacía antes).
  -- Una venta pendiente no lleva método: se registra en cada abono.
  IF p_estado = 'C' THEN
    v_metodo := COALESCE(NULLIF(BTRIM(p_metodo_pago), ''), 'efectivo');
    PERFORM cuenta_metodo_pago(v_metodo);   -- valida que el método exista
  END IF;

  -- Punto de emisión: el que se pida o el predeterminado, y tiene que estar abierto
  SELECT * INTO v_negocio FROM configuracion_negocio WHERE id = 1;
  v_punto := COALESCE((p_opciones->>'punto_emision_id')::BIGINT, v_negocio.punto_emision_id);
  IF NOT COALESCE((SELECT p.activo AND e.activo FROM puntos_emision p JOIN establecimientos e ON e.id = p.establecimiento_id WHERE p.id = v_punto), FALSE) THEN
    RAISE EXCEPTION 'El punto de emisión está inactivo o no existe: elige otro en Configuración, Facturación.';
  END IF;

  -- Fiscal o interna. Con un CAI activo lo normal es fiscal; la interna se pide.
  v_hay_cai := EXISTS (SELECT 1 FROM configuracion_fiscal WHERE activo);
  v_tipo := COALESCE(p_opciones->>'tipo_documento', CASE WHEN v_hay_cai THEN 'fiscal' ELSE 'interno' END);
  IF v_tipo NOT IN ('fiscal', 'interno') THEN RAISE EXCEPTION 'El tipo de factura no es válido.'; END IF;
  IF v_tipo = 'fiscal' AND p_opciones IS NOT NULL AND v_negocio.regimen_fiscal <> 'registrado' THEN
    RAISE EXCEPTION 'El negocio no está registrado en el SAR: solo puede dar facturas internas. Si ya se registró, cámbialo en Configuración, Facturación.'
      USING HINT = 'configurar_facturacion';
  END IF;
  v_cai_viejo := p_opciones IS NULL AND EXISTS (SELECT 1 FROM configuracion_fiscal WHERE activo AND punto_emision_id IS NULL);

  IF p_opciones IS NOT NULL THEN
    v_incluido := (parametro_vigente('ventas.precios_incluyen_isv') #>> '{}')::BOOLEAN;

    -- Comprador exonerado (art. 11.4): solo con factura fiscal, a nombre de quien está exonerado y con su respaldo
    IF jsonb_typeof(p_opciones->'exoneracion') = 'object' THEN
      IF v_tipo <> 'fiscal' THEN RAISE EXCEPTION 'Una venta exonerada necesita una factura fiscal.'; END IF;
      IF NOT EXISTS (SELECT 1 FROM clientes WHERE id = p_cliente_id AND rtn IS NOT NULL) THEN
        RAISE EXCEPTION 'Una venta exonerada necesita un cliente con RTN.';
      END IF;
      SELECT jsonb_object_agg(k, LEFT(btrim(p_opciones->'exoneracion'->>k), 60)) INTO v_exoneracion
        FROM unnest(ARRAY['orden_compra', 'constancia', 'registro_sag']) k WHERE btrim(COALESCE(p_opciones->'exoneracion'->>k, '')) <> '';
      IF v_exoneracion IS NULL THEN
        RAISE EXCEPTION 'Escribe el número de la orden de compra exenta, de la constancia de exonerado o del registro de la SAG.';
      END IF;
      SELECT id INTO v_exonerado FROM impuestos WHERE clave = 'exonerado';
    END IF;

    -- Consumidor final (art. 11): sobre el tope, la factura dice a quién se le vendió
    v_tope := parametro_numero('facturacion.tope_consumidor_final');
    IF v_tipo = 'fiscal' AND p_total > v_tope AND NOT EXISTS (SELECT 1 FROM clientes WHERE id = p_cliente_id AND rtn IS NOT NULL) THEN
      RAISE EXCEPTION 'Una factura de más de L % necesita el nombre y la identificación del cliente: elige uno con RTN o identidad.', to_char(v_tope, 'FM999,999,990.00');
    END IF;
  END IF;
  -- El ISV se cobra en la factura fiscal y, si el negocio lo eligió, también en la interna (ADR 014)
  v_cobra_isv := v_exoneracion IS NULL AND (v_tipo = 'fiscal' OR v_negocio.isv_en_facturas_internas = 'incluir');

  -- Los productos se bloquean antes que la numeración: así un punto de emisión solo hace fila en su propio CAI
  PERFORM bloquear_productos(ARRAY(SELECT (x->>'producto_id')::BIGINT FROM jsonb_array_elements(p_items) x));

  IF p_numero_factura IS NOT NULL THEN
    v_factura := p_numero_factura;
  ELSIF v_tipo = 'interno' THEN
    v_factura := obtener_siguiente_numero_interno();
  ELSIF v_cai_viejo THEN
    v_factura := obtener_siguiente_numero_fiscal();
  ELSE
    SELECT numero, cai_id INTO v_factura, v_cai_id FROM obtener_siguiente_numero_fiscal(v_punto, '01');
  END IF;

  INSERT INTO ventas (cliente_id, usuario_id, subtotal, impuesto, total, estado, numero_factura, tipo_documento, metodo_pago, punto_emision_id, configuracion_fiscal_id,
                      precios_incluyen_isv)
  VALUES (p_cliente_id, p_usuario_id, p_subtotal, p_impuesto, p_total, p_estado, v_factura, v_tipo, v_metodo, v_punto, v_cai_id, v_incluido)
  RETURNING id INTO v_venta_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP

    v_cantidad    := (v_item->>'cantidad')::NUMERIC;
    v_variante_id := NULLIF(v_item->>'variante_id', '')::BIGINT;

    IF v_cantidad IS NULL OR v_cantidad <= 0 THEN
      RAISE EXCEPTION 'Cantidad inválida en el producto %.', v_item->>'producto_id';
    END IF;

    -- FOR UPDATE: si dos ventas piden el mismo producto, la segunda espera
    SELECT * INTO v_prod
    FROM productos
    WHERE id = (v_item->>'producto_id')::BIGINT AND activo = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'El producto % no existe o está inactivo.', v_item->>'producto_id';
    END IF;

    v_precio := COALESCE((v_item->>'precio_unitario')::NUMERIC, v_prod.precio_venta);
    v_costo_unit := v_prod.precio_compra;
    v_consumo := NULL;

    -- El impuesto y la tasa de hoy quedan copiados en la línea. Si no se cobra ISV, la tasa es 0; y si el precio
    -- lo traía incluido, se le quita: la persona no paga un ISV que el negocio no va a declarar.
    v_impuesto_id := v_prod.impuesto_id;
    v_tasa := tasa_de_impuesto(v_impuesto_id);
    IF v_tasa > 0 AND NOT v_cobra_isv THEN
      IF v_incluido THEN v_precio := ROUND(v_precio / (1 + v_tasa), 2); END IF;
      v_tasa := 0;
      v_impuesto_id := COALESCE(v_exonerado, v_impuesto_id);
    END IF;

    IF v_prod.es_compuesto THEN
      -- Kit: se descuentan los componentes, el kit en sí no tiene stock
      IF v_variante_id IS NOT NULL THEN
        RAISE EXCEPTION 'El kit "%" no admite variantes.', v_prod.nombre;
      END IF;

      IF NOT EXISTS (SELECT 1 FROM componentes_producto WHERE producto_padre_id = v_prod.id) THEN
        RAISE EXCEPTION 'El kit "%" no tiene componentes definidos.', v_prod.nombre;
      END IF;

      v_costo_unit := 0;
      v_consumo := '[]'::JSONB;
      FOR v_comp IN
        SELECT p.id, p.nombre, p.stock, p.precio_compra, cp.cantidad AS cant
        FROM componentes_producto cp
        JOIN productos p ON p.id = cp.producto_hijo_id
        WHERE cp.producto_padre_id = v_prod.id
        FOR UPDATE OF p
      LOOP
        IF EXISTS (SELECT 1 FROM variantes_producto WHERE producto_id = v_comp.id AND activo) THEN
          RAISE EXCEPTION 'El componente "%" del kit "%" tiene variantes; los kits solo admiten componentes sin variantes.',
            v_comp.nombre, v_prod.nombre;
        END IF;

        IF v_comp.stock < v_comp.cant * v_cantidad THEN
          RAISE EXCEPTION 'Stock insuficiente de "%" (componente del kit "%"). Disponible: %.',
            v_comp.nombre, v_prod.nombre, trim_scale(v_comp.stock);
        END IF;

        UPDATE productos SET stock = stock - (v_comp.cant * v_cantidad) WHERE id = v_comp.id;
        v_consumo := v_consumo || jsonb_build_object('producto_id', v_comp.id, 'cantidad', v_comp.cant * v_cantidad);
        -- el costo de un kit es la suma de lo que cuestan sus componentes
        v_costo_unit := v_costo_unit + v_comp.cant * v_comp.precio_compra;
      END LOOP;

    ELSIF EXISTS (SELECT 1 FROM variantes_producto WHERE producto_id = v_prod.id AND activo) THEN
      -- Producto con variantes: el stock se descuenta de la variante elegida
      IF v_variante_id IS NULL THEN
        RAISE EXCEPTION 'El producto "%" requiere elegir una variante.', v_prod.nombre;
      END IF;

      SELECT * INTO v_var
      FROM variantes_producto
      WHERE id = v_variante_id AND producto_id = v_prod.id AND activo = TRUE
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'La variante % no existe o no pertenece al producto "%".', v_variante_id, v_prod.nombre;
      END IF;

      IF v_var.stock < v_cantidad THEN
        RAISE EXCEPTION 'Stock insuficiente de "%" (%). Disponible: %.',
          v_prod.nombre, v_var.nombre_variante, trim_scale(v_var.stock);
      END IF;

      UPDATE variantes_producto SET stock = stock - v_cantidad WHERE id = v_var.id;

    ELSE
      -- Producto simple
      IF v_variante_id IS NOT NULL THEN
        RAISE EXCEPTION 'El producto "%" no tiene variantes.', v_prod.nombre;
      END IF;

      IF v_prod.stock < v_cantidad THEN
        RAISE EXCEPTION 'Stock insuficiente de "%". Disponible: %.', v_prod.nombre, trim_scale(v_prod.stock);
      END IF;

      UPDATE productos SET stock = stock - v_cantidad WHERE id = v_prod.id;
    END IF;

    INSERT INTO detalle_venta (venta_id, producto_id, variante_id, cantidad, precio_unitario, costo_unitario, subtotal, componentes,
                               impuesto_id, tasa, base, impuesto)
    VALUES (v_venta_id, v_prod.id, v_variante_id, v_cantidad, v_precio, v_costo_unit, ROUND(v_cantidad * v_precio, 2), v_consumo,
            v_impuesto_id, v_tasa, ROUND(v_cantidad * v_precio, 2), 0);

  END LOOP;

  IF p_opciones IS NULL THEN
    PERFORM desglosar_venta_heredada(v_venta_id);
  ELSE
    PERFORM desglosar_venta(v_venta_id, v_incluido);
    SELECT SUM(base) AS base, SUM(monto) AS isv INTO v_suma FROM venta_impuestos WHERE venta_id = v_venta_id;
    IF (v_suma.base, v_suma.isv) IS DISTINCT FROM (ROUND(p_subtotal, 2), ROUND(p_impuesto, 2)) THEN
      RAISE EXCEPTION 'El total cambió mientras se cobraba: ahora es L %. Revisa la venta y vuelve a cobrar.', to_char(v_suma.base + v_suma.isv, 'FM999,999,999,990.00');
    END IF;
    IF v_tipo = 'fiscal' AND v_exoneracion IS NULL AND EXISTS (SELECT 1 FROM detalle_venta d JOIN impuestos i ON i.id = d.impuesto_id WHERE d.venta_id = v_venta_id AND i.tipo = 'exonerado') THEN
      RAISE EXCEPTION 'La venta lleva un producto exonerado: la factura necesita los datos de la exoneración del cliente.';
    END IF;
  END IF;

  IF v_cai_id IS NOT NULL THEN PERFORM emitir_documento_fiscal(v_venta_id, v_exoneracion); END IF;

  -- Partida de la venta (ingreso, impuesto, costo de ventas y caja o cuenta por cobrar)
  PERFORM contabilizar_venta(v_venta_id);

  INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, detalles)
  VALUES (p_usuario_id, 'crear_venta', 'ventas', v_venta_id,
          jsonb_build_object('numero_factura', v_factura, 'tipo_documento', v_tipo, 'total', p_total, 'metodo_pago', v_metodo)
          -- un comprobante interno habiendo CAI es una decisión de quien cobró: queda dicho
          || CASE WHEN v_tipo = 'interno' AND v_hay_cai THEN '{"con_cai_activo": true}'::JSONB ELSE '{}'::JSONB END);

  RETURN jsonb_build_object('venta_id', v_venta_id, 'numero_factura', v_factura, 'tipo_documento', v_tipo);
END;
$$;


-- =====================================================================
-- Anulación de una venta (Semana 6, decisión ADR-003). NUNCA borra: marca la venta como anulada,
-- devuelve el stock exactamente como salió, revierte su partida con una contrapartida (anular_partida)
-- y lo deja en la auditoría. El número de factura no se reutiliza.
-- Si la factura tiene abonos vigentes, primero se anulan esos abonos (cada uno revierte su propio asiento).
-- =====================================================================
CREATE OR REPLACE FUNCTION anular_venta(p_venta_id BIGINT, p_usuario_id BIGINT, p_motivo TEXT, p_ip TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v           ventas%ROWTYPE;
  d           RECORD;
  c           RECORD;
  v_motivo    TEXT := NULLIF(BTRIM(p_motivo), '');
  v_partida   BIGINT;
  v_reversa   BIGINT;
  v_devuelto  JSONB := '[]'::JSONB;
  v_aprox     BOOLEAN := FALSE;
  v_contab    TEXT;
BEGIN
  IF v_motivo IS NULL OR char_length(v_motivo) < 5 THEN
    RAISE EXCEPTION 'Escribe el motivo de la anulación (al menos 5 caracteres).';
  END IF;

  SELECT * INTO v FROM ventas WHERE id = p_venta_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La factura no existe.'; END IF;
  IF v.anulada THEN RAISE EXCEPTION 'La factura % ya está anulada.', v.numero_factura; END IF;
  IF EXISTS (SELECT 1 FROM abonos_clientes WHERE venta_id = p_venta_id AND NOT anulado) THEN
    RAISE EXCEPTION 'La factura % tiene abonos registrados. Anula primero esos abonos en Finanzas → Cuentas por cobrar.', v.numero_factura;
  END IF;

  -- 1. El stock vuelve exactamente como salió
  PERFORM bloquear_productos(ARRAY(
    SELECT producto_id FROM detalle_venta WHERE venta_id = p_venta_id
    UNION SELECT (x->>'producto_id')::BIGINT FROM detalle_venta dv, jsonb_array_elements(dv.componentes) x WHERE dv.venta_id = p_venta_id));
  FOR d IN
    SELECT dv.id, dv.producto_id, dv.variante_id, dv.cantidad, dv.componentes, p.es_compuesto
      FROM detalle_venta dv JOIN productos p ON p.id = dv.producto_id
     WHERE dv.venta_id = p_venta_id ORDER BY dv.id
  LOOP
    IF d.componentes IS NOT NULL THEN
      -- kit: se devuelve lo que la venta descontó de cada componente (guardado al vender)
      FOR c IN SELECT (x->>'producto_id')::BIGINT AS producto_id, (x->>'cantidad')::NUMERIC AS cantidad
                 FROM jsonb_array_elements(d.componentes) x
      LOOP
        UPDATE productos SET stock = stock + c.cantidad WHERE id = c.producto_id;
        v_devuelto := v_devuelto || jsonb_build_object('producto_id', c.producto_id, 'cantidad', c.cantidad, 'por_kit', d.producto_id);
      END LOOP;
    ELSIF d.es_compuesto THEN
      -- kit vendido antes de la migración 09 (no guardó su consumo): se usa la composición actual
      v_aprox := TRUE;
      FOR c IN SELECT cp.producto_hijo_id AS producto_id, cp.cantidad * d.cantidad AS cantidad
                 FROM componentes_producto cp WHERE cp.producto_padre_id = d.producto_id
      LOOP
        UPDATE productos SET stock = stock + c.cantidad WHERE id = c.producto_id;
        v_devuelto := v_devuelto || jsonb_build_object('producto_id', c.producto_id, 'cantidad', c.cantidad, 'por_kit', d.producto_id);
      END LOOP;
    ELSIF d.variante_id IS NOT NULL THEN
      UPDATE variantes_producto SET stock = stock + d.cantidad WHERE id = d.variante_id;
      v_devuelto := v_devuelto || jsonb_build_object('producto_id', d.producto_id, 'variante_id', d.variante_id, 'cantidad', d.cantidad);
    ELSE
      UPDATE productos SET stock = stock + d.cantidad WHERE id = d.producto_id;
      v_devuelto := v_devuelto || jsonb_build_object('producto_id', d.producto_id, 'cantidad', d.cantidad);
    END IF;
  END LOOP;

  -- 2. La contabilidad: contrapartida exacta de la partida de la venta (si la tiene)
  SELECT id INTO v_partida FROM partidas
   WHERE origen_tipo = 'venta' AND origen_id = p_venta_id AND reversa_de IS NULL
   ORDER BY id LIMIT 1;
  IF v_partida IS NOT NULL THEN
    v_reversa := anular_partida(v_partida, p_usuario_id, 'factura ' || v.numero_factura || ' — ' || v_motivo);
    v_contab := 'revertida';
  ELSIF (SELECT contabilidad_inicio FROM configuracion_negocio WHERE id = 1) IS NOT NULL THEN
    v_contab := 'sin_partida';        -- la venta es anterior al inicio de la contabilidad
  ELSE
    v_contab := 'sin_contabilidad';
  END IF;

  -- 3. La venta queda marcada (no se borra nada)
  UPDATE ventas
     SET anulada = TRUE, anulada_en = NOW(), anulada_por = p_usuario_id, motivo_anulacion = LEFT(v_motivo, 300)
   WHERE id = p_venta_id;

  -- 4. Auditoría
  PERFORM registrar_auditoria(
    p_usuario_id, 'anular_venta', 'ventas', p_venta_id,
    'Anuló la factura ' || v.numero_factura || ' por ' || TO_CHAR(v.total, 'FM999999990.00') || ': ' || LEFT(v_motivo, 200),
    jsonb_build_object('numero_factura', v.numero_factura, 'total', v.total, 'estado', v.estado, 'metodo_pago', v.metodo_pago,
                       'motivo', v_motivo, 'partida', v_partida, 'partida_anulacion', v_reversa, 'contabilidad', v_contab,
                       'stock_devuelto', v_devuelto, 'kit_con_composicion_actual', v_aprox),
    p_ip);

  RETURN jsonb_build_object('venta_id', p_venta_id, 'numero_factura', v.numero_factura, 'partida_anulacion_id', v_reversa,
                            'contabilidad', v_contab, 'kit_con_composicion_actual', v_aprox);
END;
$$;

-- ---------------------------------------------------------------------
-- Una venta emitida conserva su tipo y su número (Fase B1, ADR 014): una factura fiscal no se vuelve interna, ni al
-- revés. Si hubo un error, se anula y se emite otra.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_ventas_emitidas()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'La venta % ya se emitió: su tipo de factura y su número no se cambian. Si hay un error, anúlala y emite otra.', OLD.numero_factura;
END;
$$;

CREATE OR REPLACE TRIGGER trg_ventas_emitidas
  BEFORE UPDATE OF tipo_documento, numero_factura, punto_emision_id, configuracion_fiscal_id ON ventas
  FOR EACH ROW
  WHEN ((OLD.tipo_documento, OLD.numero_factura, OLD.punto_emision_id, OLD.configuracion_fiscal_id)
        IS DISTINCT FROM (NEW.tipo_documento, NEW.numero_factura, NEW.punto_emision_id, NEW.configuracion_fiscal_id))
  EXECUTE FUNCTION fn_ventas_emitidas();
