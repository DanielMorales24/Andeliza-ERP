// Configuración, Parámetros (Fase A, ADR 007): valor vigente, historial, registrar un valor nuevo y anular
// uno registrado por error. Quien decide es el servidor (permisos y reglas en la base); esta pantalla solo
// ofrece lo que el servidor permite.
document.addEventListener('alpine:init', function () {
  const NOMBRES_MODULO = { impuestos: 'Impuestos', contabilidad: 'Contabilidad', ventas: 'Ventas', compras: 'Compras', inventario: 'Inventario', planilla: 'Planilla', activos: 'Activos fijos' };
  const aviso = function (m, t) { if (window.toast) window.toast(m, t); };

  Alpine.data('configParametros', function () {
    return {
      d: { parametros: [], puedeEditar: false, hoy: '' },
      abierto: null,
      formulario: null,
      guardando: false,
      errF: '',
      anulando: null,
      motivo: '',
      errA: '',

      init() { this.d = JSON.parse(document.getElementById('datos-pagina').textContent); },

      get grupos() {
        const porModulo = {};
        this.d.parametros.forEach(function (p) { (porModulo[p.modulo] = porModulo[p.modulo] || []).push(p); });
        return Object.keys(porModulo).map(function (m) {
          return { modulo: m, nombre: NOMBRES_MODULO[m] || (m.charAt(0).toUpperCase() + m.slice(1)), parametros: porModulo[m] };
        });
      },

      alternar(clave) { this.abierto = this.abierto === clave ? null : clave; },

      abrirFormulario(p) {
        this.errF = '';
        this.formulario = { clave: p.clave, valor: '', vigente_desde: this.d.hoy, fuente: '', notas: '' };
      },

      async registrar() {
        this.errF = '';
        this.guardando = true;
        try {
          const r = await api('/configuracion/parametros', { method: 'POST', body: this.formulario });
          this.d.parametros = r.parametros;
          this.abierto = this.formulario.clave;
          this.formulario = null;
          aviso('Valor registrado. El anterior quedó en el historial.');
        } catch (e) {
          this.errF = e.message;
        } finally {
          this.guardando = false;
        }
      },

      async anular(id) {
        this.errA = '';
        this.guardando = true;
        try {
          const r = await api('/configuracion/parametros/' + id + '/anular', { method: 'POST', body: { motivo: this.motivo } });
          this.d.parametros = r.parametros;
          this.anulando = null;
          aviso('Valor anulado. El anterior volvió a regir en ese período.');
        } catch (e) {
          this.errA = e.message;
        } finally {
          this.guardando = false;
        }
      },
    };
  });
});
