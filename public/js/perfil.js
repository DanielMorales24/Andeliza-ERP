// Mi perfil → Alertas de ventas por Telegram (Semana 9, ADR-005). Solo se carga para el administrador.
// El enlace lo genera el servidor (un código de un solo uso, 15 minutos) y no se guarda en el navegador.
document.addEventListener('alpine:init', function () {
  Alpine.data('alertasTelegram', function () {
    return {
      vinculado: false,
      desde: '',
      enlace: '',
      minutos: 15,
      trabajando: false,
      aviso: '',

      init() {
        const nodo = document.getElementById('datos-telegram');
        if (!nodo) return;
        const d = JSON.parse(nodo.textContent);
        this.vinculado = d.vinculado === true;
        this.desde = d.desde || '';
      },

      async generar() {
        if (this.trabajando) return;
        this.trabajando = true;
        try {
          const r = await api('/perfil/telegram/enlace', { method: 'POST', body: {} });
          this.enlace = r.enlace;
          this.minutos = r.minutos || 15;
          this.aviso = 'Enlace listo. Ábrelo en Telegram y presiona Iniciar.';
        } catch (e) {
          toast(e.message, 'error');
        } finally {
          this.trabajando = false;
        }
      },

      async copiar() {
        try {
          await navigator.clipboard.writeText(this.enlace);
          toast('Enlace copiado. Sirve una sola vez.', 'ok');
        } catch (e) {
          toast('No se pudo copiar. Mantén presionado el botón «Abrir en Telegram» para copiarlo.', 'error');
        }
      },

      async desvincular() {
        if (this.trabajando) return;
        this.trabajando = true;
        try {
          await api('/perfil/telegram/desvincular', { method: 'POST', body: {} });
          this.vinculado = false;
          this.desde = '';
          this.enlace = '';
          toast('Listo: ya no recibirás las alertas de ventas en Telegram.', 'ok');
        } catch (e) {
          toast(e.message, 'error');
        } finally {
          this.trabajando = false;
        }
      },
    };
  });
});
