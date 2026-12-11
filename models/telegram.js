// Suscriptores de los avisos por Telegram (Semana 9, ADR-004, migración 10).
// Une un número de celular (normalizado: solo dígitos, con el código del país) con un chat privado del bot.
const db = require('../db');
const { CODIGO_PAIS } = require('../utils/telefono');

// La regla de utils/telefono.js (normalizarTelefono), escrita en SQL para comparar con clientes.telefono,
// que es texto libre: solo dígitos y sin el "00" internacional del principio.
const sqlNormalizado = (columna) => `regexp_replace(regexp_replace(${columna}, '\\D', '', 'g'), '^00', '')`;

// Clientes activos cuyo teléfono es este número. Un número local (8 dígitos) se compara con el código del país
// antepuesto; uno de 10 a 15 dígitos ya lo trae. Puede haber más de uno (una familia comparte el celular).
async function clientesConTelefono(telefono) {
  const local = sqlNormalizado('telefono');
  const { rows } = await db.query(
    `SELECT id FROM clientes
      WHERE activo AND telefono IS NOT NULL
        AND ((length(${local}) = 8 AND $2 || ${local} = $1)
          OR (length(${local}) BETWEEN 10 AND 15 AND ${local} = $1))
      ORDER BY id`,
    [telefono, CODIGO_PAIS()]
  );
  return rows;
}

// Une el número con el chat y lo deja activo. Un número y un chat aparecen una sola vez:
//   - si el chat ya tenía otro número (la persona cambió de celular), se actualiza;
//   - si el número estaba en otro chat (otra cuenta de Telegram con el mismo celular, que Telegram ya
//     verificó para esta), el anterior se suelta.
async function vincular(telefono, chatId) {
  return db.transaccion(async (c) => {
    await c.query('DELETE FROM telegram_suscriptores WHERE telefono = $1 AND chat_id <> $2', [telefono, String(chatId)]);
    const { rows } = await c.query(
      `INSERT INTO telegram_suscriptores (telefono, chat_id, activo) VALUES ($1, $2, TRUE)
       ON CONFLICT (chat_id) DO UPDATE SET telefono = EXCLUDED.telefono, activo = TRUE
       RETURNING id`,
      [telefono, String(chatId)]
    );
    return rows[0].id;
  });
}

// La persona escribió /stop o bloqueó el bot: deja de recibir avisos (la fila queda, inactiva)
async function desactivar(chatId) {
  const { rowCount } = await db.query('UPDATE telegram_suscriptores SET activo = FALSE WHERE chat_id = $1 AND activo', [String(chatId)]);
  return rowCount > 0;
}

// El chat activo de un número, o null
async function chatDe(telefono) {
  const { rows } = await db.query('SELECT chat_id FROM telegram_suscriptores WHERE telefono = $1 AND activo', [telefono]);
  return rows[0] ? rows[0].chat_id : null;
}

module.exports = { clientesConTelefono, vincular, desactivar, chatDe, sqlNormalizado };
