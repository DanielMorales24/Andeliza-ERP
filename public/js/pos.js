// Punto de venta. Todo el carrito vive en el navegador y se valida contra el stock del catálogo
// que ya está cargado; el servidor vuelve a validar y recalcula al cobrar (es quien manda).

// Los totales salen de public/js/totales.js, el mismo archivo que usa el servidor.
const redondear2 = function (n) { return Math.round((Number(n) + 1e-9) * 100) / 100; };

document.addEventListener('alpine:init', function () {
  Alpine.data('pos', function () {
    return {
      d: { productos: [], clientes: [], isv: { regimen: '', incluidos: false, enInternas: 'incluir', tope: 0, impuestos: [] }, tiposVariante: [], unidadesDecimales: [], facturacion: null, usuarioId: 0, permisos: {} },
      productos: [],
      clientes: [],
      stockP: {},
      stockV: {},
      porId: {},

      // catálogo
      busqueda: '',
      categoria: '',
      vista: 'tarjetas',
      limite: 48,
      ultimaCarga: 0,

      // carrito
      carrito: [],
      cliente: null,
      pendiente: false,
      notificar: false,    // «Notificar por Telegram» (Semana 9, ADR-004): desmarcada en cada venta nueva
      metodo: '',          // método de pago de la venta de contado
      menuTipo: false,          // las opciones del indicador «con qué factura sale»
      enlaceCobro: null,        // dónde se arregla el error del cobro, si el servidor lo dice
      tipoFactura: 'interna',   // 'fiscal' con un CAI activo; la persona puede cambiarlo si tiene el permiso
      exonerada: false,         // el comprador está exonerado del ISV (art. 11.4): pide al menos uno de los tres números
      exo: { orden_compra: '', constancia: '', registro_sag: '' },
      fechaVenc: '',
      clave: null,
      consumo: {},
      totales: { subtotal: 0, impuesto: 0, total: 0, importes: [], precios: [], impuestos: [] },
      confirmarVaciar: false,
      uid: 1,

      // pantallas
      escritorio: true,
      drawer: false,
      mv: null,
      mc: false,
      fc: { nombre: '', telefono: '', rtn: '', correo: '' },
      errorCliente: '',
      guardandoCliente: false,

      // cliente (autocompletado)
      qCliente: '',
      listaCliente: false,
      idxCliente: -1,

      // cobro
      cobrando: false,
      errorCobro: '',
      exito: null,

      // asistente de cobro (Semana 10): modal paso a paso que se abre con «Cobrar»
      mcobro: false,
      paso: 'forma',       // forma (contado o crédito) → metodo | vence → telegram
      dirPaso: 'adelante', // hacia dónde entra el paso nuevo (la animación)

      init() {
        this.d = JSON.parse(document.getElementById('datos-pagina').textContent);
        this.metodo = this.metodoInicial();
        this.tipoFactura = this.tipoInicial();
        this.clientes = this.d.clientes.map((c) => this.prepararCliente(c));
        this.cargarProductos(this.d.productos);

        const guardada = preferencia.leer('vista:pos', 'tarjetas');
        this.vista = guardada === 'lista' ? 'lista' : 'tarjetas';

        // En escritorio el carrito es una columna; en móvil es un panel que sube desde abajo
        if (window.matchMedia) {
          const mq = window.matchMedia('(min-width: 1024px)');
          this.escritorio = mq.matches;
          const cambio = (e) => { this.escritorio = e.matches; if (e.matches) this.drawer = false; };
          if (mq.addEventListener) mq.addEventListener('change', cambio); else if (mq.addListener) mq.addListener(cambio);
        }

        this.$watch('busqueda', () => { this.limite = 48; });
        this.$watch('categoria', () => { this.limite = 48; });
        this.restaurar();
        this.recalcular();
      },

      // =============== Catálogo ===============
      cargarProductos(lista) {
        this.productos = lista.map((p) => {
          p._h = normalizarTexto([p.nombre, p.sku, p.categoria, p.variantes.map((v) => v.sku + ' ' + v.nombre).join(' ')].join(' '));
          return p;
        });
        this.stockP = {};
        this.stockV = {};
        this.porId = {};
        this.productos.forEach((p) => {
          this.porId[p.id] = p;
          if (!p.es_compuesto) this.stockP[p.id] = Number(p.stock);
          p.variantes.forEach((v) => { this.stockV[v.id] = Number(v.stock); });
        });
        // Un componente de kit que no está en el catálogo (inactivo) también se descuenta: usa el stock que trae el kit
        this.productos.forEach((p) => p.componentes.forEach((c) => {
          if (this.stockP[c.producto_id] === undefined) this.stockP[c.producto_id] = Number(c.stock);
        }));
        this.ultimaCarga = Date.now();
      },

      get categorias() {
        return [...new Set(this.productos.map((p) => p.categoria).filter(Boolean))]
          .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
      },
      get filtrados() {
        const q = normalizarTexto(this.busqueda.trim());
        return this.productos.filter((p) => (!this.categoria || p.categoria === this.categoria) && (!q || p._h.includes(q)));
      },
      get visibles() { return this.filtrados.slice(0, this.limite); },

      cambiarVista(v) { this.vista = v; preferencia.guardar('vista:pos', v); },

      // Enter en el buscador (lector de códigos): SKU exacto de variante o producto lo agrega directo
      buscarEnter() {
        const q = this.busqueda.trim().toLowerCase();
        if (!q) return;
        for (const p of this.productos) {
          const v = p.variantes.find((x) => (x.sku || '').toLowerCase() === q);
          if (v) { this.agregarVariante(p, v, 1); this.busqueda = ''; return; }
        }
        const exacto = this.productos.find((p) => (p.sku || '').toLowerCase() === q);
        const unico = this.filtrados.length === 1 ? this.filtrados[0] : null;
        const elegido = exacto || unico;
        if (elegido) { this.tocar(elegido); this.busqueda = ''; return; }
        toast(this.filtrados.length ? 'Hay varios resultados: toca el producto que buscas.' : 'No se encontró «' + this.busqueda.trim() + '».', 'error');
      },

      // =============== Stock ===============
      permiteDecimales(unidad) { return (this.d.unidadesDecimales || []).includes(String(unidad || '').toLowerCase()); },

      // Qué stock consume una unidad de este producto (kit = sus componentes, variante = su stock propio)
      necesidades(p, varianteId) {
        if (p.es_compuesto) {
          return p.componentes.map((c) => ({ clave: 'p:' + c.producto_id, stock: this.stockP[c.producto_id], por: Number(c.cantidad) }));
        }
        if (p.variantes.length) return [{ clave: 'v:' + varianteId, stock: this.stockV[varianteId], por: 1 }];
        return [{ clave: 'p:' + p.id, stock: this.stockP[p.id], por: 1 }];
      },

      // Cuántas unidades más se pueden agregar, descontando lo que ya está en el carrito
      disponible(p, varianteId) {
        if (!p.es_compuesto && p.variantes.length && !varianteId) {
          return p.variantes.reduce((s, v) => s + this.disponible(p, v.id), 0);
        }
        const nec = this.necesidades(p, varianteId);
        if (!nec.length) return 0;
        let min = Infinity;
        nec.forEach((n) => {
          const libre = (Number(n.stock) || 0) - (this.consumo[n.clave] || 0);
          min = Math.min(min, n.por > 0 ? libre / n.por : 0);
        });
        if (!isFinite(min)) return 0;
        return Math.max(0, this.permiteDecimales(p.unidad) ? Math.floor(min * 100 + 1e-6) / 100 : Math.floor(min + 1e-6));
      },
      disponibleLinea(l) { return this.disponible(this.porId[l.producto_id], l.variante_id); },

      enCarrito(p) {
        return this.carrito.filter((l) => l.producto_id === p.id).reduce((s, l) => s + l.cantidad, 0);
      },
      agotado(p) { return this.disponible(p) <= 0; },

      estadoStock(p) {
        const d = this.disponible(p);
        const enc = this.enCarrito(p);
        if (d <= 0) return { texto: enc > 0 ? 'Todo en el carrito' : 'Agotado', clase: enc > 0 ? 'ins-marca' : 'ins-agotado' };
        const poco = p.es_compuesto || p.variantes.length ? d <= 3 : d <= Math.max(Number(p.stock_minimo) || 0, 0);
        return { texto: (poco ? 'Quedan ' : '') + cantidad(d) + (poco ? '' : ' disponibles'), clase: poco ? 'ins-bajo' : 'ins-ok' };
      },

      // =============== Agregar al carrito ===============
      tocar(p) {
        if (this.exito) this.nuevaVenta(false);
        if (p.variantes.length) { this.abrirVariante(p); return; }
        if (this.disponible(p) < 1) { toast('«' + p.nombre + '»: no hay más stock disponible.', 'error'); return; }
        this.agregarLinea(p, null, 1);
      },

      agregarVariante(p, v, cant) {
        if (this.exito) this.nuevaVenta(false);
        if (this.disponible(p, v.id) < cant) { toast('«' + p.nombre + '» (' + v.nombre + '): no hay más stock disponible.', 'error'); return false; }
        this.agregarLinea(p, v, cant);
        return true;
      },

      agregarLinea(p, v, cant) {
        const clave = p.id + ':' + (v ? v.id : 0);
        const existente = this.carrito.find((l) => l.clave === clave);
        if (existente) {
          existente.cantidad = redondear2(existente.cantidad + cant);
        } else {
          this.carrito.push({
            uid: this.uid++, clave: clave, producto_id: p.id, variante_id: v ? v.id : null,
            nombre: p.nombre, detalle: v ? v.nombre : '', sku: v && v.sku ? v.sku : p.sku,
            precio: Number(p.precio_venta), cantidad: cant, unidad: p.unidad, esKit: p.es_compuesto,
            decimales: this.permiteDecimales(p.unidad),
          });
        }
        this.cambioCarrito();
      },

      // =============== Modal de variantes ===============
      tiposDe(p) {
        const tipos = (this.d.tiposVariante || []).filter((t) => p.variantes.some((v) => v.atributos && v.atributos[t]));
        return tipos;
      },
      valoresDe(p, tipo) {
        const vistos = [];
        p.variantes.forEach((v) => { const x = v.atributos && v.atributos[tipo]; if (x && !vistos.includes(x)) vistos.push(x); });
        return vistos;
      },
      abrirVariante(p) {
        const sel = {};
        this.tiposDe(p).forEach((t) => {
          // Si solo hay un valor posible (ej. una sola talla) ya viene elegido
          const valores = this.valoresDe(p, t);
          sel[t] = valores.length === 1 ? valores[0] : '';
        });
        // directa: productos cuyas variantes no tienen atributos (talla, equipo...), solo nombre
        this.mv = { p: p, sel: sel, cantidad: 1, error: '', directa: p.variantes.length === 1 ? p.variantes[0].id : null };
      },
      elegirDirecta(v) {
        this.mv.directa = this.mv.directa === v.id ? null : v.id;
        this.mv.error = '';
        this.ajustarCantidadVariante();
      },
      cerrarVariante() { this.mv = null; },

      // Variantes que cumplen lo ya elegido (ignorando el tipo que se está evaluando)
      variantesCon(sel, ignorar) {
        const p = this.mv.p;
        return p.variantes.filter((v) => Object.keys(sel).every((t) => t === ignorar || !sel[t] || (v.atributos && v.atributos[t]) === sel[t]));
      },
      // ¿Queda stock de este valor en alguna combinación? (si no, el chip no se puede tocar)
      valorExiste(tipo, valor) {
        const p = this.mv.p;
        return p.variantes.some((v) => v.atributos && v.atributos[tipo] === valor && this.disponible(p, v.id) > 0);
      },
      // ¿Hay stock de este valor combinado con lo demás que se eligió? (si no, el chip se ve atenuado,
      // pero se puede tocar: al hacerlo se suelta la opción que no combina)
      valorDisponible(tipo, valor) {
        const p = this.mv.p;
        const sel = Object.assign({}, this.mv.sel);
        sel[tipo] = valor;
        return this.variantesCon(sel).some((v) => this.disponible(p, v.id) > 0);
      },
      elegirValor(tipo, valor) {
        const sel = this.mv.sel;
        sel[tipo] = sel[tipo] === valor ? '' : valor;
        // Si lo que ya estaba elegido en otro tipo no existe con este valor, se suelta
        Object.keys(sel).forEach((t) => {
          if (t !== tipo && sel[t] && !this.valorDisponible(t, sel[t])) sel[t] = '';
        });
        this.mv.error = '';
        this.ajustarCantidadVariante();
      },
      // La variante concreta, cuando ya se eligieron todos los tipos
      get varianteElegida() {
        if (!this.mv) return null;
        const tipos = Object.keys(this.mv.sel);
        if (!tipos.length) return this.mv.directa ? this.mv.p.variantes.find((v) => v.id === this.mv.directa) || null : null;
        if (tipos.some((t) => !this.mv.sel[t])) return null;
        const c = this.variantesCon(this.mv.sel);
        return c.length === 1 ? c[0] : null;
      },
      get disponibleVariante() {
        const v = this.varianteElegida;
        return v ? this.disponible(this.mv.p, v.id) : 0;
      },
      ajustarCantidadVariante() {
        const max = this.disponibleVariante;
        if (max > 0 && this.mv.cantidad > max) this.mv.cantidad = max;
        if (this.mv.cantidad < 1) this.mv.cantidad = 1;
      },
      cambiarCantidadVariante(delta) {
        const max = this.disponibleVariante;
        const nueva = Math.floor(Number(this.mv.cantidad) || 1) + delta;
        if (nueva < 1) return;
        if (nueva > max) { this.mv.error = max > 0 ? 'Solo hay ' + cantidad(max) + ' disponibles.' : ''; return; }
        this.mv.error = '';
        this.mv.cantidad = nueva;
      },
      escribirCantidadVariante(valor) {
        const n = Math.floor(Number(String(valor).replace(',', '.')));
        const max = this.disponibleVariante;
        if (!(n >= 1)) { this.mv.cantidad = 1; return; }
        if (max > 0 && n > max) { this.mv.cantidad = max; this.mv.error = 'Solo hay ' + cantidad(max) + ' disponibles.'; return; }
        this.mv.error = '';
        this.mv.cantidad = n;
      },
      confirmarVariante() {
        const v = this.varianteElegida;
        if (!v) {
          const faltan = Object.keys(this.mv.sel).filter((t) => !this.mv.sel[t]);
          this.mv.error = faltan.length ? 'Elige ' + faltan.join(' y ') + '.' : 'Elige una opción.';
          return;
        }
        const cant = Math.floor(Number(this.mv.cantidad)) || 1;
        if (cant > this.disponibleVariante) { this.mv.error = 'Solo hay ' + cantidad(this.disponibleVariante) + ' disponibles.'; return; }
        if (this.agregarVariante(this.mv.p, v, cant)) this.mv = null;
      },

      // =============== Carrito ===============
      get unidades() { return this.carrito.reduce((s, l) => s + l.cantidad, 0); },
      // Con un CAI activo cada venta nueva empieza como factura fiscal: la interna se elige una por una
      tipoInicial() { return this.d.facturacion && this.d.facturacion.modo === 'sar' ? 'fiscal' : 'interna'; },
      recibirFacturacion(f) {
        const cambio = !this.d.facturacion || this.d.facturacion.modo !== f.modo || !f.puedeElegir;
        this.d.facturacion = f;
        if (cambio) this.tipoFactura = this.tipoInicial();
      },
      // Lo que dicen el indicador de arriba, el carrito y el asistente de cobro: qué se emite, con qué número y,
      // si la factura fiscal no va a poder salir, por qué (d.facturacion.bloqueo, models/fiscal.js)
      get nombreTipo() { return this.tipoFactura === 'fiscal' ? 'Factura fiscal (CAI)' : 'Factura interna'; },
      get numeroTipo() {
        const f = this.d.facturacion;
        if (!f) return '';
        if (this.tipoFactura === 'fiscal') return f.siguiente || '';
        return f.modo === 'sar' ? f.siguienteInterna : f.siguiente;
      },
      get fiscalBloqueada() { return this.tipoFactura === 'fiscal' && !!(this.d.facturacion || {}).bloqueo; },
      get avisoTipo() {
        const f = this.d.facturacion;
        if (!f || this.tipoFactura !== 'fiscal') return '';
        if (f.bloqueo) return f.bloqueo + ' No se puede dar factura fiscal.';
        return f.restantes <= 5 ? 'Quedan ' + f.restantes + ' números del CAI.' : '';
      },
      // Verde: fiscal. Rojo: fiscal que se va a rechazar. Ámbar: interna elegida pudiendo dar fiscal. Gris: solo interna
      get tonoTipo() {
        if (this.tipoFactura === 'fiscal') return this.fiscalBloqueada ? 'tipo-bloqueada' : 'tipo-fiscal';
        return this.d.facturacion && this.d.facturacion.modo === 'sar' ? 'tipo-elegida' : 'tipo-interna';
      },
      get opcionesDeTipo() {
        const f = this.d.facturacion;
        if (!f || f.modo !== 'sar') return [];
        return [
          { clave: 'fiscal', nombre: 'Factura fiscal (CAI)', detalle: f.bloqueo || 'La siguiente es ' + f.siguiente + '.' },
          { clave: 'interna', nombre: 'Factura interna', detalle: 'La siguiente es ' + f.siguienteInterna + '. No es válida para crédito fiscal.' },
        ];
      },
      elegirTipo(tipo, enfocar) {
        this.tipoFactura = tipo;
        this.menuTipo = false;
        this.cambioDatos();
        if (enfocar) this.$nextTick(() => document.getElementById('pos-tipo').focus());
      },
      // Una exoneración es de un cliente con nombre y siempre va en factura fiscal
      get puedeExonerar() { return this.d.isv.regimen === 'registrado' && this.tipoFactura === 'fiscal' && !!this.cliente; },
      get esExonerada() { return this.exonerada && this.puedeExonerar; },
      get lineasISV() { return this.totales.impuestos.filter((i) => i.tasa > 0); },
      porcentaje(tasa) { return +(tasa * 100).toFixed(2) + ' %'; },
      // Art. 11: pasado el tope, la factura necesita la identificación del comprador. La regla la aplica la base
      get faltaIdentificar() {
        return this.tipoFactura === 'fiscal' && this.d.isv.tope > 0 && this.totales.total > this.d.isv.tope && !(this.cliente && this.cliente.rtn);
      },

      // Se llama después de cambiar los PRODUCTOS o las CANTIDADES (agregar, quitar, sumar, restar, vaciar).
      // Un carrito distinto es un cobro distinto: la clave se renueva.
      cambioCarrito() {
        this.clave = null;
        this.cambioDatos();
      },

      // Se llama después de cambiar el método de pago, el cliente, el crédito, el tipo de comprobante o el vencimiento. Es el MISMO
      // cobro y la clave se conserva: si el intento anterior sí llegó al servidor (se cortó la red y la
      // respuesta se perdió), el reintento devuelve esa venta tal como quedó registrada, con el aviso en la
      // vista de éxito, en vez de registrar una segunda. Si no llegó, se registra con los datos nuevos.
      cambioDatos() {
        this.errorCobro = '';
        this.confirmarVaciar = false;
        this.recalcular();   // el comprobante y la exoneración cambian el ISV
        this.guardar();
      },

      recalcular() {
        const consumo = {};
        this.carrito.forEach((l) => {
          const p = this.porId[l.producto_id];
          if (!p) return;
          this.necesidades(p, l.variante_id).forEach((n) => {
            consumo[n.clave] = redondear2((consumo[n.clave] || 0) + n.por * l.cantidad);
          });
        });
        this.consumo = consumo;
        this.totales = Totales.totalesDeVenta(
          this.carrito.map((l) => ({ precio: l.precio, cantidad: l.cantidad, impuestoId: (this.porId[l.producto_id] || {}).impuesto_id })),
          this.d.isv, { interna: this.tipoFactura === 'interna', exonerada: this.esExonerada }
        );
      },

      sumar(l) {
        const paso = 1;
        if (this.disponibleLinea(l) < paso) { toast('No hay más stock de «' + l.nombre + '».', 'error'); return; }
        l.cantidad = redondear2(l.cantidad + paso);
        this.cambioCarrito();
      },
      restar(l) {
        if (l.cantidad <= 1) return;
        l.cantidad = redondear2(l.cantidad - 1);
        this.cambioCarrito();
      },
      // Cantidad escrita a mano: se ajusta a lo posible
      fijarCantidad(l, valor, el) {
        let n = Number(String(valor).replace(',', '.'));
        const max = redondear2(l.cantidad + this.disponibleLinea(l));
        if (!(n > 0)) { if (el) el.value = l.cantidad; return; }
        n = l.decimales ? redondear2(n) : Math.floor(n);
        if (n < (l.decimales ? 0.01 : 1)) n = l.decimales ? 0.01 : 1;
        if (n > max) { n = max; toast('Solo hay ' + cantidad(max) + ' disponibles de «' + l.nombre + '».', 'error'); }
        l.cantidad = n;
        if (el) el.value = n;
        this.cambioCarrito();
      },
      quitar(l) {
        this.carrito = this.carrito.filter((x) => x.uid !== l.uid);
        this.cambioCarrito();
      },
      vaciar() {
        if (!this.carrito.length) return;
        if (!this.confirmarVaciar) {
          this.confirmarVaciar = true;
          setTimeout(() => { this.confirmarVaciar = false; }, 3500);
          return;
        }
        this.carrito = [];
        this.cliente = null;
        this.pendiente = false;
        this.notificar = false;
        this.fechaVenc = '';
        this.cambioCarrito();
      },

      // =============== Cliente ===============
      prepararCliente(c) {
        c._h = normalizarTexto([c.nombre, c.telefono, c.rtn].join(' '));
        c._d = String((c.telefono || '') + (c.rtn || '')).replace(/\D/g, '');
        return c;
      },
      get resultadosCliente() {
        const q = normalizarTexto(this.qCliente.trim());
        if (!q) return [];
        const digitos = q.replace(/\D/g, '');
        return this.clientes
          .filter((c) => c._h.includes(q) || (digitos.length >= 3 && c._d.includes(digitos)))
          .slice(0, 8);
      },
      moverCliente(delta) {
        const n = this.resultadosCliente.length;
        if (!n) return;
        this.listaCliente = true;
        this.idxCliente = (this.idxCliente + delta + n) % n;
      },
      enterCliente() {
        const r = this.resultadosCliente;
        if (!r.length) return;
        this.elegirCliente(r[this.idxCliente >= 0 ? this.idxCliente : 0]);
      },
      elegirCliente(c) {
        this.cliente = c;
        this.qCliente = '';
        this.listaCliente = false;
        this.idxCliente = -1;
        this.cambioDatos();
      },
      quitarCliente() { this.cliente = null; this.notificar = false; this.cambioDatos(); },

      abrirNuevoCliente() {
        if ((this.d.permisos || {}).crearCliente === false) return;   // el servidor también lo rechaza
        const q = this.qCliente.trim();
        const soloDigitos = /^[\d\s-]+$/.test(q);
        this.fc = { nombre: q && !soloDigitos ? q : '', telefono: q && soloDigitos ? q : '', rtn: '', correo: '' };
        this.errorCliente = '';
        this.listaCliente = false;
        this.mc = true;
        this.$nextTick(() => { const el = document.getElementById('nc-nombre'); if (el) el.focus(); });
      },
      cerrarNuevoCliente() { if (!this.guardandoCliente) this.mc = false; },
      async guardarCliente() {
        this.errorCliente = '';
        this.guardandoCliente = true;
        try {
          const r = await api('/pos/clientes', { method: 'POST', body: this.fc });
          const c = this.prepararCliente(r.cliente);
          this.clientes.push(c);
          this.clientes.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es', { sensitivity: 'base' }));
          this.mc = false;
          this.elegirCliente(c);
          toast('Cliente creado y agregado a la venta.');
        } catch (e) {
          this.errorCliente = e.message;
        } finally {
          this.guardandoCliente = false;
        }
      },

      // =============== Cobrar ===============
      generarClave() {
        if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
        return 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
      },

      // Atajos de plazo para ventas a crédito: hoy + N días
      fechaEnDias(dias) {
        const p = this.d.hoy.split('-').map(Number);
        return new Date(Date.UTC(p[0], p[1] - 1, p[2] + dias)).toISOString().slice(0, 10);
      },
      plazo(dias) {
        this.fechaVenc = this.fechaEnDias(dias);
        this.cambioDatos();
      },

      // Lo que pasó con el aviso por Telegram que pidió la caja (controllers/pos.js → services/avisosService.js)
      textoTelegram(estado) {
        return ({
          en_camino: 'El aviso por Telegram va en camino al cliente.',
          sin_telefono: 'No se envió el aviso: el cliente no tiene un celular válido en su ficha.',
          sin_suscripcion: 'No se envió el aviso: el cliente no se ha suscrito a los avisos por Telegram.',
          no_disponible: 'No se pudo enviar el aviso por Telegram en este momento.',
        })[estado] || '';
      },

      // El primer método activo (normalmente efectivo) es el que viene marcado en cada venta nueva
      metodoInicial() { return (this.d.metodosPago && this.d.metodosPago[0]) ? this.d.metodosPago[0][0] : 'efectivo'; },

      quitarExoneracion() { this.exonerada = false; this.exo = { orden_compra: '', constancia: '', registro_sag: '' }; },

      datosVenta() {
        return {
          cliente_id: this.cliente ? this.cliente.id : null,
          fecha_vencimiento: this.pendiente && this.fechaVenc ? this.fechaVenc : null,
          tipo_factura: this.tipoFactura,
          items: this.carrito.map((l) => ({ producto_id: l.producto_id, variante_id: l.variante_id, cantidad: l.cantidad })),
        };
      },

      // =============== Asistente de cobro (Semana 10) ===============
      // Junta los MISMOS datos que antes estaban a la vista en el carrito (contado o crédito, método de pago,
      // vencimiento y el aviso por Telegram) y los guarda igual (cambioDatos): abrir, cerrar o volver atrás no toca
      // la clave del cobro. La clave se crea en el primer intento de cobro, como siempre (cobrar).
      get avisoPosible() { return this.d.telegram === true && !!this.cliente; },   // con Consumidor Final no hay a quién avisar
      get pasosCobro() {
        const pasos = ['forma', this.pendiente ? 'vence' : 'metodo'];
        if (this.avisoPosible) pasos.push('telegram');
        return pasos;
      },
      get indicePaso() { return Math.max(0, this.pasosCobro.indexOf(this.paso)); },
      get ultimoPaso() { return this.indicePaso === this.pasosCobro.length - 1; },
      get anuncioCobro() {
        if (this.cobrando) return 'Cobrando la venta…';
        return this.exito ? 'Venta registrada. Número ' + this.exito.numero_corto + ', total ' + dinero(this.exito.total) + '.' : '';
      },

      abrirCobro() {
        if (!this.carrito.length || this.cobrando) return;
        if (!this.avisoPosible) this.notificar = false;
        this.menuTipo = false;
        this.errorCobro = '';
        this.enlaceCobro = null;
        this.dirPaso = 'adelante';
        this.paso = 'forma';
        this.mcobro = true;
        this.$nextTick(() => this.enfocarPaso());
      },
      cerrarCobro() {
        if (this.cobrando) return;
        if (this.exito) { this.nuevaVenta(); return; }   // cerrar el comprobante es empezar la venta siguiente
        this.mcobro = false;
        this.$nextTick(() => { const b = document.getElementById('pos-cobrar'); if (b) b.focus(); });
      },
      irAPaso(destino, dir) {
        this.dirPaso = dir;
        this.paso = destino;
        this.$nextTick(() => this.enfocarPaso());
      },
      // «Continuar» o, en el último paso, «Cobrar»
      siguientePaso() {
        if (this.cobrando) return;
        if (!this.carrito.length) { this.cerrarCobro(); return; }   // el stock se agotó mientras tanto y el carrito quedó vacío
        if (this.ultimoPaso) { this.cobrar(); return; }
        this.irAPaso(this.pasosCobro[this.indicePaso + 1], 'adelante');
      },
      pasoAnterior() {
        if (this.cobrando) return;
        if (this.indicePaso === 0) { this.cerrarCobro(); return; }
        this.irAPaso(this.pasosCobro[this.indicePaso - 1], 'atras');
      },
      // Tocar una opción la elige y pasa al paso siguiente; en el último paso solo la elige (cobra el botón «Cobrar»)
      elegirForma(credito) {
        if (this.cobrando) return;
        this.pendiente = credito;
        this.cambioDatos();
        this.siguientePaso();
      },
      elegirMetodo(clave) {
        if (this.cobrando) return;
        this.metodo = clave;
        this.cambioDatos();
        if (!this.ultimoPaso) this.siguientePaso();
      },
      elegirAviso(si) {
        if (this.cobrando) return;
        this.notificar = si && this.avisoPosible;
        this.cambioDatos();
      },

      // Al entrar a un paso, el foco va a la opción marcada (Enter la confirma) o al primer control
      enfocarPaso() {
        const panel = this.$refs.panelCobro;
        const seccion = panel && panel.querySelector('[data-paso="' + this.paso + '"]');
        if (!seccion) return;
        const el = seccion.querySelector('[role="radio"][aria-checked="true"]') || seccion.querySelector('[data-foco]') || seccion.querySelector('button, input');
        if (el) el.focus();
      },
      // Flechas dentro de un grupo de opciones (patrón radiogroup): mueven el foco y eligen, sin avanzar de paso
      teclaOpcion(e) {
        const delta = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (!delta) return;
        e.preventDefault();
        const radios = [...e.currentTarget.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]')];
        const destino = radios[(radios.indexOf(e.currentTarget) + delta + radios.length) % radios.length];
        destino.focus();
        destino.dispatchEvent(new CustomEvent('elegir-opcion'));
      },
      // Con el modal abierto, Tab y Mayús+Tab dan la vuelta dentro de él (el resto de la pantalla queda inerte)
      atraparFoco(e) {
        if (!this.mcobro) return;
        const panel = this.$refs.panelCobro;
        if (!panel) return;
        const enfocables = [...panel.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
          .filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0);
        if (!enfocables.length) return;
        const i = enfocables.indexOf(document.activeElement);
        if (i === -1) { e.preventDefault(); enfocables[e.shiftKey ? enfocables.length - 1 : 0].focus(); return; }
        if (e.shiftKey && i === 0) { e.preventDefault(); enfocables[enfocables.length - 1].focus(); }
        else if (!e.shiftKey && i === enfocables.length - 1) { e.preventDefault(); enfocables[0].focus(); }
      },

      async cobrar() {
        if (this.cobrando || !this.carrito.length) return;
        this.errorCobro = '';
        this.enlaceCobro = null;
        this.cobrando = true;
        // Mismo cobro reintentado = misma clave: el servidor devuelve la venta que ya existe en vez de crear otra.
        // Se guarda ANTES de enviar: si la red se cae o la página se recarga a medio cobro, el reintento la reusa.
        if (!this.clave) { this.clave = this.generarClave(); this.guardar(); }
        try {
          const r = await api('/pos/cobrar', {
            method: 'POST',
            body: Object.assign(this.datosVenta(), {
              pendiente: this.pendiente, clave: this.clave, metodo_pago: this.pendiente ? null : this.metodo,
              notificar_telegram: this.notificar && !!this.cliente,
              total: this.totales.total,   // si ya no es el que corresponde, el servidor no cobra y dice el nuevo
              exoneracion: this.esExonerada ? this.exo : null,
            }),
          });
          // repetida: el servidor ya tenía esta clave, así que devolvió la venta del primer intento sin tocarla
          this.exito = Object.assign({}, r.venta, { repetida: r.repetida === true, telegram: r.telegram || null });
          this.carrito = [];
          this.cliente = null;
          this.pendiente = false;
          this.notificar = false;
          this.metodo = this.metodoInicial();
          this.tipoFactura = this.tipoInicial();
          this.quitarExoneracion();
          this.fechaVenc = '';
          this.clave = null;
          this.recalcular();
          this.guardar();
          this.refrescarCatalogo();
          // El comprobante aparece en el mismo modal: el foco va a su título («Venta registrada»)
          this.$nextTick(() => { const t = document.getElementById('cobro-titulo'); if (t) t.focus(); });
        } catch (e) {
          this.errorCobro = e.red
            ? 'No se pudo confirmar la venta por la conexión. Revisa tu internet y vuelve a tocar Cobrar: no se duplicará.'
            : e.message;
          this.enlaceCobro = e.enlace || null;
          if (!e.red) this.refrescarCatalogo(true);
        } finally {
          this.cobrando = false;
        }
      },

      nuevaVenta(enfocar) {
        this.exito = null;
        this.errorCobro = '';
        this.mcobro = false;
        this.paso = 'forma';
        if (!this.escritorio) this.drawer = false;
        if (enfocar !== false) this.$nextTick(() => { const el = document.getElementById('pos-buscar'); if (el) el.focus(); });
      },

      cotizar() {
        if (!this.carrito.length) { toast('Agrega productos para cotizar.', 'error'); return; }
        this.$refs.datosCot.value = JSON.stringify(this.datosVenta());
        this.$refs.formCot.submit();
      },

      // =============== Stock al día ===============
      async refrescarCatalogo(conAviso) {
        try {
          const r = await api('/pos/catalogo');
          this.cargarProductos(r.productos);
          this.recibirFacturacion(r.facturacion);
          this.d.isv = r.isv;
          this.reconciliar(conAviso);
        } catch (e) { /* si no hay red se sigue con lo que hay cargado */ }
      },

      // Ajusta el carrito a un catálogo nuevo: precios, productos que ya no están y cantidades que ya no alcanzan
      reconciliar(avisar) {
        const avisos = [];
        const consumo = {};
        const nuevas = [];
        this.carrito.forEach((l) => {
          const p = this.porId[l.producto_id];
          const v = p && l.variante_id ? p.variantes.find((x) => x.id === l.variante_id) : null;
          if (!p || (l.variante_id && !v)) { avisos.push('«' + l.nombre + '» ya no está disponible y se quitó.'); return; }

          const nec = this.necesidades(p, l.variante_id);
          let max = Infinity;
          nec.forEach((n) => {
            max = Math.min(max, n.por > 0 ? ((Number(n.stock) || 0) - (consumo[n.clave] || 0)) / n.por : 0);
          });
          max = !isFinite(max) ? 0 : (l.decimales ? Math.floor(max * 100 + 1e-6) / 100 : Math.floor(max + 1e-6));

          if (max <= 0) { avisos.push('«' + l.nombre + '» se agotó y se quitó del carrito.'); return; }
          if (l.cantidad > max) { avisos.push('«' + l.nombre + '»: solo quedan ' + cantidad(max) + '.'); l.cantidad = max; }
          if (redondear2(l.precio) !== redondear2(p.precio_venta)) avisos.push('«' + l.nombre + '» cambió de precio.');

          l.precio = Number(p.precio_venta);
          l.nombre = p.nombre;
          nec.forEach((n) => { consumo[n.clave] = redondear2((consumo[n.clave] || 0) + n.por * l.cantidad); });
          nuevas.push(l);
        });
        const cambio = avisos.length > 0;
        this.carrito = nuevas;
        this.recalcular();
        // La clave NO se renueva aquí: este ajuste no lo hizo la persona. Si un cobro ya llegó al servidor, el
        // stock bajó por esa misma venta y el carrito se ajusta; con la misma clave el reintento devuelve esa
        // venta en lugar de cobrar otra vez lo que quedó. Si no llegó, se registra con lo que hay ahora.
        if (cambio) {
          this.guardar();
          if (avisar !== false) toast('Se actualizó el carrito: ' + avisos[0] + (avisos.length > 1 ? ' (y ' + (avisos.length - 1) + ' más)' : ''), 'error');
        }
        return avisos;
      },

      // Al volver a la pestaña después de un rato, el stock puede haber cambiado
      alVolver() {
        if (document.visibilityState === 'visible' && Date.now() - this.ultimaCarga > 2 * 60 * 1000) this.refrescarCatalogo(true);
      },

      // =============== Carrito guardado (sobrevive a recargar la página) ===============
      // Con el carrito se guarda la clave del cobro en curso: sin ella, un cobro que llegó al servidor pero cuya
      // respuesta se perdió se cobraría dos veces al recargar. La clave solo cambia cuando la persona cambia los
      // productos o las cantidades (cambioCarrito) o cuando el cobro termina bien (no queda nada guardado).
      llave() { return 'pos:carrito:' + this.d.usuarioId; },
      guardar() {
        try {
          if (!this.carrito.length) { window.localStorage.removeItem(this.llave()); return; }
          window.localStorage.setItem(this.llave(), JSON.stringify({
            t: Date.now(),
            clave: this.clave,
            cliente_id: this.cliente ? this.cliente.id : null,
            pendiente: this.pendiente,
            notificar: this.notificar,
            metodo: this.metodo,
            tipo: this.tipoFactura,
            exo: this.esExonerada ? this.exo : null,
            fecha_venc: this.fechaVenc,
            lineas: this.carrito.map((l) => ({ producto_id: l.producto_id, variante_id: l.variante_id, cantidad: l.cantidad })),
          }));
        } catch (e) { /* almacenamiento bloqueado: no pasa nada */ }
      },
      restaurar() {
        try {
          const crudo = window.localStorage.getItem(this.llave());
          if (!crudo) return;
          const g = JSON.parse(crudo);
          if (!g || !Array.isArray(g.lineas) || Date.now() - g.t > 12 * 60 * 60 * 1000) { window.localStorage.removeItem(this.llave()); return; }

          g.lineas.forEach((x) => {
            const p = this.porId[x.producto_id];
            const v = p && x.variante_id ? p.variantes.find((y) => y.id === x.variante_id) : null;
            if (!p || (x.variante_id && !v) || !(Number(x.cantidad) > 0)) return;
            this.carrito.push({
              uid: this.uid++, clave: p.id + ':' + (v ? v.id : 0), producto_id: p.id, variante_id: v ? v.id : null,
              nombre: p.nombre, detalle: v ? v.nombre : '', sku: v && v.sku ? v.sku : p.sku, precio: Number(p.precio_venta),
              cantidad: Number(x.cantidad), unidad: p.unidad, esKit: p.es_compuesto, decimales: this.permiteDecimales(p.unidad),
            });
          });
          this.cliente = g.cliente_id ? this.clientes.find((c) => c.id === g.cliente_id) || null : null;
          this.pendiente = !!g.pendiente;
          this.notificar = !!g.notificar && !!this.cliente && this.d.telegram === true;
          if (g.metodo && this.d.metodosPago.some((m) => m[0] === g.metodo)) this.metodo = g.metodo;
          if (g.tipo === 'interna' && this.d.facturacion && this.d.facturacion.puedeElegir) this.tipoFactura = 'interna';
          if (g.exo && this.puedeExonerar) { this.exonerada = true; Object.keys(this.exo).forEach((k) => { this.exo[k] = String(g.exo[k] || ''); }); }
          this.fechaVenc = typeof g.fecha_venc === 'string' && g.fecha_venc >= this.d.hoy ? g.fecha_venc : '';
          // Mismo formato que exige el servidor (controllers/pos.js); una clave dañada se descarta
          this.clave = typeof g.clave === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(g.clave) ? g.clave : null;

          const avisos = this.reconciliar(false);
          if (this.carrito.length) {
            // Si algo cambió mientras tanto (stock, precio), se dice qué fue
            const detalle = avisos.length ? ' ' + avisos[0] + (avisos.length > 1 ? ' (y ' + (avisos.length - 1) + ' más)' : '') : '';
            toast('Recuperé la venta que tenías en curso.' + detalle, avisos.length ? 'error' : 'ok');
          } else {
            this.guardar();
          }
        } catch (e) { /* un carrito guardado dañado se ignora */ }
      },
    };
  });
});
