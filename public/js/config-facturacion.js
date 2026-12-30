// Configuración, Facturación (Fase B1): el CAI del SAR y los establecimientos y puntos de emisión.
// La interfaz solo ofrece lo que el servidor permite; quien decide es el servidor, y su mensaje se muestra tal cual.
document.addEventListener('alpine:init', function () {
  const aviso = function (m, t) { if (window.toast) window.toast(m, t); };

  Alpine.data('configFacturacion', function () {
    return {
      d: { fiscal: null, modo: null, tasaPorDefecto: null, tasasImpuesto: [], direccionNegocio: '', hoy: '' },
      sar: false,
      f: { cai: '', rango_inicio: '', rango_fin: '', fecha_limite: '', tasa: '', pie_legal: '' },
      guardandoF: false,
      errF: '',

      establecimientos: [],
      ventana: null,        // 'establecimiento' o 'punto'
      v: {},
      guardando: false,
      err: '',

      init() {
        this.d = JSON.parse(document.getElementById('datos-pagina').textContent);
        this.establecimientos = this.d.establecimientos;
        const fi = this.d.fiscal;
        this.sar = Boolean(fi && fi.activo);
        this.f = {
          cai: fi ? fi.cai : '', rango_inicio: fi ? String(fi.rangoInicio) : '', rango_fin: fi ? String(fi.rangoFin) : '',
          fecha_limite: fi ? fi.fechaLimite : '', tasa: String(fi ? fi.tasaPct : this.d.tasaPorDefecto), pie_legal: fi ? fi.pieLegal : '',
        };
      },

      get modoTexto() {
        const m = this.d.modo;
        if (!m) return '';
        if (m.modo === 'sar') return 'Modo actual: facturación con CAI del SAR. Quedan ' + m.restantes + ' números y vence el ' + window.fechaTexto(m.fechaLimite) + '.';
        return 'Modo actual: comprobantes internos' + (m.siguiente ? ' (el siguiente es ' + m.siguiente + ')' : '') + '.';
      },

      async guardarFacturacion() {
        this.errF = '';
        this.guardandoF = true;
        try {
          const r = await api('/configuracion/facturacion', { method: 'PUT', body: Object.assign({ sar: this.sar }, this.sar ? this.f : {}) });
          this.d.modo = r.modo;
          this.d.fiscal = r.fiscal;
          aviso(this.sar ? 'Facturación con CAI del SAR activada' : 'Facturación interna activada');
        } catch (e) {
          this.errF = e.message;
        } finally {
          this.guardandoF = false;
        }
      },

      // ---------- Establecimientos y puntos de emisión ----------
      direccionDe(e) {
        if (e.codigo === '000') return this.d.direccionNegocio || 'Sin dirección: escríbela en Configuración, Negocio.';
        return e.direccion;
      },
      get tituloVentana() {
        const que = this.ventana === 'punto' ? 'punto de emisión' : 'establecimiento';
        if (this.v.id) return 'Editar ' + que;
        return this.ventana === 'punto' ? 'Nuevo punto de emisión en ' + this.v.establecimiento : 'Nuevo establecimiento';
      },
      abrir(que, fila, establecimiento) {
        this.err = '';
        this.v = fila
          ? { id: fila.id, codigo: fila.codigo, nombre: fila.nombre, direccion: fila.direccion || '', activo: fila.activo }
          : { id: null, codigo: '', nombre: '', direccion: '', activo: true };
        if (establecimiento) { this.v.establecimiento_id = establecimiento.id; this.v.establecimiento = establecimiento.codigo + ' ' + establecimiento.nombre; }
        this.ventana = que;
        this.$nextTick(function () { document.getElementById('e-codigo').focus(); });
      },
      cerrar() { if (!this.guardando) { this.ventana = null; this.err = ''; } },

      async guardar() {
        this.err = '';
        this.guardando = true;
        const base = this.ventana === 'punto' ? '/configuracion/puntos-emision' : '/configuracion/establecimientos';
        const cuerpo = { codigo: this.v.codigo, nombre: this.v.nombre, activo: Boolean(this.v.activo) };
        if (this.ventana === 'punto') cuerpo.establecimiento_id = this.v.establecimiento_id;
        else cuerpo.direccion = this.v.codigo === '000' ? '' : this.v.direccion;
        try {
          const r = await api(base + (this.v.id ? '/' + this.v.id : ''), { method: this.v.id ? 'PUT' : 'POST', body: cuerpo });
          this.establecimientos = r.establecimientos;
          this.ventana = null;
          aviso('Cambios guardados');
        } catch (e) {
          this.err = e.message;
        } finally {
          this.guardando = false;
        }
      },
      async pedir(ruta, metodo, mensaje) {
        try {
          this.establecimientos = (await api(ruta, { method: metodo })).establecimientos;
          aviso(mensaje);
        } catch (e) {
          aviso(e.message, 'error');
        }
      },
      predeterminar(p) { return this.pedir('/configuracion/puntos-emision/' + p.id + '/predeterminado', 'PUT', p.prefijo + ' es el punto predeterminado'); },
      borrar(que, id) {
        if (!window.confirm('¿Borrarlo? Solo se puede si nunca se usó.')) return null;
        return this.pedir('/configuracion/' + que + '/' + id, 'DELETE', 'Borrado');
      },
    };
  });
});
