// Monitoreo proactivo (Semana 9). Público: lo llama un servicio externo cada 5 minutos, identificado con
// CRON_SECRET (controllers/monitoreo.js). No pasa por requireAuth porque no hay sesión.
const express = require('express');
const controlador = require('../controllers/monitoreo');

const router = express.Router();

router.get('/salud', controlador.salud);

module.exports = router;
