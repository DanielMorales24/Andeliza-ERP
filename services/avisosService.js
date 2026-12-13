// Aviso de una compra por Telegram (Semana 9, ADR-004).
//
// El punto de venta lo pide solo cuando la caja marca «Notificar por Telegram» y la venta es NUEVA: un cobro
// reintentado que el servidor reconoce por su clave (repetida) no vuelve a avisar.
//
// Se hace en dos partes para no hacer esperar a la caja:
//   1. prepararAvisoDeVenta, antes de responder: busca en la base si el número del cliente está suscrito
//      (una consulta rápida). Así la vista de éxito puede decir si el aviso sale o por qué no.
//   2. enviar(), después de responder (utils/segundoPlano.js): el mensaje a Telegram, con su límite de 3 s.
//
// El mensaje lleva lo mínimo: el negocio, el número del comprobante, la fecha, el total y si quedó pendiente.
// Ni los productos ni el vendedor.
const Telegram = require('./telegramService');
const Suscriptores = require('../models/telegram');
const Duenos = require('../models/duenos');
const { normalizarTelefono } = require('../utils/telefono');
const { dinero, fecha, fechaHora } = require('../utils/formato');
const { motivo } = require('../utils/errores');

function textoDeVenta(venta, nombreNegocio) {
  const lineas = [
    `${nombreNegocio}: registramos tu compra.`,
    '',
    `Comprobante: ${venta.numero_factura}`,
    `Fecha: ${fechaHora(venta.creado_en)}`,
    `Total: ${dinero(venta.total)}`,
  ];
  if (venta.estado !== 'C') {
    lineas.push('Queda pendiente de pago' + (venta.fecha_vencimiento ? `; vence el ${fecha(venta.fecha_vencimiento)}.` : '.'));
  }
  lineas.push('', 'Gracias por tu compra. Para dejar de recibir estos avisos, escribe /stop.');
  return lineas.join('\n');
}

// Qué pasa con el aviso de esta venta. Nunca lanza.
//   { estado: 'en_camino', enviar }   el cliente está suscrito: enviar() manda el mensaje
//   { estado: 'sin_telefono' }        venta sin cliente, o el cliente no tiene un celular válido
//   { estado: 'sin_suscripcion' }     el número no está vinculado al bot (o escribió /stop)
//   { estado: 'no_disponible' }       Telegram no está configurado o la base no respondió
async function prepararAvisoDeVenta(venta, nombreNegocio) {
  try {
    if (!Telegram.configurado()) return { estado: 'no_disponible' };
    const telefono = venta && venta.cliente_id ? normalizarTelefono(venta.cliente_telefono) : null;
    if (!telefono) return { estado: 'sin_telefono' };
    const chatId = await Suscriptores.chatDe(telefono);
    if (!chatId) return { estado: 'sin_suscripcion' };
    const texto = textoDeVenta(venta, nombreNegocio);
    return {
      estado: 'en_camino',
      enviar: async () => {
        const r = await Telegram.enviarMensaje(chatId, texto, { detalle: true });
        // 403: la persona bloqueó el bot. Deja de estar suscrita hasta que vuelva con /start.
        if (!r.ok && r.codigo === 403) await Suscriptores.desactivar(chatId);
        return r.ok;
      },
    };
  } catch (err) {
    console.error('[telegram] no se pudo preparar el aviso de la venta:', motivo(err));
    return { estado: 'no_disponible' };
  }
}

// Alerta de una venta NUEVA a los administradores que vincularon su Telegram (Semana 9, ADR-005). Corre después de
// responder a la caja (utils/segundoPlano.js). Lleva lo mínimo: el comprobante y el total, sin el cliente.
// Devuelve cuántos mensajes aceptó Telegram. Un 403 (la persona bloqueó el bot) desvincula ese chat.
const textoParaDuenos = (venta) => `💰 Nueva venta: ${venta.numero_factura} - ${dinero(venta.total)}`;

async function avisarVentaADuenos(venta) {
  if (!Telegram.configurado()) return 0;
  const chats = await Duenos.chatsDeAdministradores();
  if (!chats.length) return 0;
  const texto = textoParaDuenos(venta);
  const enviados = await Promise.all(chats.map(async (chat) => {
    const r = await Telegram.enviarMensaje(chat, texto, { detalle: true });
    if (!r.ok && r.codigo === 403) await Duenos.desvincularChat(chat);
    return r.ok;
  }));
  return enviados.filter(Boolean).length;
}

module.exports = { prepararAvisoDeVenta, textoDeVenta, avisarVentaADuenos, textoParaDuenos };
