// Monitoreo proactivo (Semana 9). Público: lo llama GitHub Actions cada 5 minutos (.github/workflows/cron-salud.yml), identificado con
// CRON_SECRET (controllers/monitoreo.js). No pasa por requireAuth porque no hay sesión.
const express = require('express');
const controlador = require('../controllers/monitoreo');

const router = express.Router();

router.get('/salud', controlador.salud);

module.exports = router;
