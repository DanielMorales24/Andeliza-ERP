// Configuración, Facturación (Fase B1): el régimen fiscal y el ISV, el CAI del SAR y los establecimientos y puntos de emisión.
// La interfaz solo ofrece lo que el servidor permite; quien decide es el servidor, y su mensaje se muestra tal cual.
document.addEventListener('alpine:init', function () {
  const aviso = function (m, t) { if (window.toast) window.toast(m, t); };

  Alpine.data('configFacturacion', function () {
    return {
      d: { modo: null, isv: { regimen: '', impuestos: [] }, direccionNegocio: '', hoy: '' },
      fi: { impuesto_defecto: '', internas: 'incluir' },
      fr: false,            // la ventana de cambiar el régimen
      regimenImpuesto: 'gravado_isv_general',
      cais: [],
      guia: { aplica: false, completa: false, listos: 0, total: 0, faltan: [], pasos: [] },
      verGuia: false,       // con todo completo, los datos se ven solo si se piden
      fc: null,             // el formulario del CAI
      establecimientos: [],
      ventana: null,        // 'establecimiento' o 'punto'
      v: {},
      guardando: false,
      err: '',

      init() {
        this.d = JSON.parse(document.getElementById('datos-pagina').textContent);
        this.cais = this.d.cais;
        this.guia = this.d.guia;
        this.establecimientos = this.d.establecimientos;
        this.recibirIsv(this.d.isv);
      },

      // ---------- Régimen fiscal e ISV ----------
      get registrado() { return this.d.isv.regimen === 'registrado'; },
      nombreImpuesto(i) { return i.nombre + (i.tasa > 0 ? ' (' + +(i.tasa * 100).toFixed(2) + ' %)' : ''); },
      recibirIsv(isv) {
        this.d.isv = isv;
        this.fi = { impuesto_defecto: isv.porDefecto, internas: isv.enInternas };
      },
      async guardarIsv() {
        this.guardando = true;
        try {
          const r = await api('/configuracion/isv', { method: 'PUT', body: this.fi });
          this.guia = r.guia;
          this.recibirIsv(r.isv);
          aviso('Cambios guardados');
        } catch (e) {
          aviso(e.message, 'error');
        } finally {
          this.guardando = false;
        }
      },
      abrirRegimen() {
        this.err = '';
        this.fr = true;
        this.$nextTick(() => document.getElementById(this.registrado ? 'g-confirmar' : 'g-impuesto').focus());
      },
      async guardarRegimen() {
        this.err = '';
        this.guardando = true;
        try {
          const cuerpo = this.registrado ? { regimen: 'no_registrado' } : { regimen: 'registrado', impuesto: this.regimenImpuesto };
          const r = await api('/configuracion/regimen', { method: 'PUT', body: cuerpo });
          this.recibirIsv(r.isv);
          this.guia = r.guia;
          this.fr = false;
          aviso('Régimen cambiado: ' + r.productos + ' productos actualizados');
        } catch (e) {
          this.err = e.message;
        } finally {
          this.guardando = false;
        }
      },

      // ---------- CAI ----------
      get modoTexto() {
        const m = this.d.modo;
        if (!m) return '';
        if (m.modo === 'interno') return 'Las ventas salen con factura interna. La siguiente es ' + m.siguiente + '.';
        if (m.bloqueo) return m.bloqueo + ' La caja no puede dar facturas fiscales hasta que se registre uno; las internas sí salen.';
        return 'Las ventas salen con factura fiscal, y la caja puede cambiar a interna. La siguiente es ' + m.siguiente + '.';
      },
      get puntos() {
        return this.establecimientos.filter(function (e) { return e.activo; })
          .reduce(function (todos, e) { return todos.concat(e.puntos.filter(function (p) { return p.activo; })); }, []);
      },
      ejemplo(n) {
        const id = this.fc.punto_emision_id;
        const p = this.puntos.find(function (x) { return String(x.id) === id; });
        return p ? p.prefijo + '-01-' + String(n).padStart(8, '0') : '';
      },
      abrirCai(k) {
        this.err = '';
        const predeterminado = this.puntos.find(function (p) { return p.predeterminado; }) || this.puntos[0];
        this.fc = k
          ? { id: k.id, punto_emision_id: String(k.puntoId), cai: k.cai, rango_inicio: k.rangoInicio, rango_fin: k.rangoFin, primer_numero: k.proximo || '', fecha_limite: k.fechaLimite, pie_legal: k.pieLegal }
          : { id: null, punto_emision_id: String(predeterminado.id), cai: '', rango_inicio: '', rango_fin: '', primer_numero: '', fecha_limite: '', pie_legal: '' };
        this.$nextTick(function () { document.getElementById('c-cai').focus(); });
      },
      recibirCais(r) { this.cais = r.cais; this.d.modo = r.modo; this.guia = r.guia; },
      async guardarCai() {
        this.err = '';
        this.guardando = true;
        try {
          this.recibirCais(await api('/configuracion/cai' + (this.fc.id ? '/' + this.fc.id : ''), { method: this.fc.id ? 'PUT' : 'POST', body: this.fc }));
          this.fc = null;
          aviso('CAI guardado');
        } catch (e) {
          this.err = e.message;
        } finally {
          this.guardando = false;
        }
      },
      async estadoCai(k) {
        if (k.activo && !window.confirm('¿Apagar este CAI? Mientras no haya otro activo en el punto, sus ventas no saldrán con factura del SAR.')) return;
        try {
          this.recibirCais(await api('/configuracion/cai/' + k.id + '/activo', { method: 'PUT', body: { activo: !k.activo } }));
          aviso(k.activo ? 'CAI apagado' : 'CAI activado');
        } catch (e) {
          aviso(e.message, 'error');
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
      // Desde la guía: corregir el código del punto con el que se factura, o el de su establecimiento
      editarPredeterminado(que) {
        const e = this.establecimientos.find(function (x) { return x.puntos.some(function (p) { return p.predeterminado; }); });
        if (que === 'establecimiento') this.abrir('establecimiento', e);
        else this.abrir('punto', e.puntos.find(function (p) { return p.predeterminado; }), e);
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
      cerrar() { if (!this.guardando) { this.ventana = null; this.fc = null; this.fr = false; this.err = ''; } },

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
          this.guia = r.guia;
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
          const r = await api(ruta, { method: metodo });
          this.establecimientos = r.establecimientos;
          this.guia = r.guia;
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
