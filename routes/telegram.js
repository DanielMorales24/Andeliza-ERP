// Avisos por Telegram (Semana 9, ADR-004). Público: lo llama Telegram, que se identifica con el secreto
// del webhook (controllers/telegram.js). No pasa por requireAuth porque no hay sesión.
const express = require('express');
const controlador = require('../controllers/telegram');

const router = express.Router();

router.post('/webhook', controlador.webhook);

module.exports = router;
