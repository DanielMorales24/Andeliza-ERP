// Alertas de ventas a los administradores por Telegram (Semana 9, ADR-005, migración 11).
// El chat va en usuarios.telegram_chat_id: el personal no se mezcla con los clientes (telegram_suscriptores).
//
// «Administrador» es lo mismo que en toda la aplicación (utils/permisos.js): el rol de fábrica «admin»
// (roles.nombre = 'admin' y es_sistema), activo, y una cuenta activa. Se comprueba al vincular y OTRA VEZ en cada
// envío: si alguien deja de ser administrador o se desactiva, deja de recibir alertas aunque su chat siga guardado.
const db = require('../db');

const ES_ADMINISTRADOR = "u.activo AND r.activo AND r.es_sistema AND r.nombre = 'admin'";

// Guarda la huella del código de un solo uso que el administrador generó en Mi perfil (reemplaza uno anterior)
async function guardarCodigo(usuarioId, huella, expira) {
  await db.query('UPDATE usuarios SET telegram_codigo_hash = $2, telegram_codigo_expira = $3 WHERE id = $1', [usuarioId, huella, expira]);
}

// Vincula el chat con la cuenta dueña del código. El código se consume al primer uso, sirva o no.
//   { estado: 'vinculado', usuarioId }    era un administrador: desde ahora recibe las alertas en ese chat
//   { estado: 'sin_permiso', usuarioId }  el código era de una cuenta que ya no es administradora (o está inactiva)
//   { estado: 'invalido' }                no existe, ya se usó o venció
async function vincularConCodigo(huella, chatId) {
  return db.transaccion(async (c) => {
    const { rows } = await c.query(
      `SELECT u.id, (${ES_ADMINISTRADOR}) AS es_administrador
         FROM usuarios u JOIN roles r ON r.id = u.rol_id
        WHERE u.telegram_codigo_hash = $1 AND u.telegram_codigo_expira > NOW()
        FOR UPDATE OF u`,
      [huella]
    );
    if (!rows[0]) return { estado: 'invalido' };
    const { id, es_administrador: esAdministrador } = rows[0];
    await c.query('UPDATE usuarios SET telegram_codigo_hash = NULL, telegram_codigo_expira = NULL WHERE id = $1', [id]);
    if (!esAdministrador) return { estado: 'sin_permiso', usuarioId: id };
    // Un chat recibe las alertas de una sola cuenta: si estaba en otra, pasa a esta
    await c.query('UPDATE usuarios SET telegram_chat_id = NULL, telegram_vinculado_en = NULL WHERE telegram_chat_id = $1 AND id <> $2', [String(chatId), id]);
    await c.query('UPDATE usuarios SET telegram_chat_id = $1, telegram_vinculado_en = NOW() WHERE id = $2', [String(chatId), id]);
    return { estado: 'vinculado', usuarioId: id };
  });
}

// Mi perfil: ¿está vinculado y desde cuándo?
async function estado(usuarioId) {
  const { rows } = await db.query('SELECT telegram_chat_id IS NOT NULL AS vinculado, telegram_vinculado_en AS desde FROM usuarios WHERE id = $1', [usuarioId]);
  return rows[0] || { vinculado: false, desde: null };
}

// Mi perfil → Desvincular. Borra también un código pendiente. Devuelve true si estaba vinculado.
async function desvincularUsuario(usuarioId) {
  const { rows } = await db.query(
    `UPDATE usuarios u SET telegram_chat_id = NULL, telegram_vinculado_en = NULL, telegram_codigo_hash = NULL, telegram_codigo_expira = NULL
       FROM (SELECT id, telegram_chat_id AS antes FROM usuarios WHERE id = $1) a
      WHERE u.id = a.id
      RETURNING a.antes IS NOT NULL AS estaba`,
    [usuarioId]
  );
  return Boolean(rows[0] && rows[0].estaba);
}

// La persona escribió /stop, bloqueó el bot o Telegram respondió 403: ese chat deja de recibir alertas.
// Devuelve el id de la cuenta que lo tenía, o null.
async function desvincularChat(chatId) {
  const { rows } = await db.query('UPDATE usuarios SET telegram_chat_id = NULL, telegram_vinculado_en = NULL WHERE telegram_chat_id = $1 RETURNING id', [String(chatId)]);
  return rows[0] ? rows[0].id : null;
}

// Los chats de los administradores vigentes que vincularon su Telegram
async function chatsDeAdministradores() {
  const { rows } = await db.query(
    `SELECT u.telegram_chat_id AS chat FROM usuarios u JOIN roles r ON r.id = u.rol_id
      WHERE u.telegram_chat_id IS NOT NULL AND ${ES_ADMINISTRADOR} ORDER BY u.id`
  );
  return rows.map((f) => f.chat);
}

module.exports = { guardarCodigo, vincularConCodigo, estado, desvincularUsuario, desvincularChat, chatsDeAdministradores };
