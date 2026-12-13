// /perfil y /perfil/actividad: cualquier persona con sesión iniciada, sin permiso de módulo (es su propia información).
// /perfil/telegram/*: solo el administrador (Semana 9, ADR-005). Vincular su Telegram le hace recibir las ventas de
// todo el negocio fuera del sistema, así que el servidor lo exige aunque la pantalla ya oculte la sección.
const express = require('express');
const { requireAuth, requireAdmin } = require('../middlewares/auth');
const C = require('../controllers/perfil');

const router = express.Router();

router.get('/', requireAuth, C.index);
router.get('/actividad', requireAuth, C.actividad);
router.post('/telegram/enlace', requireAuth, requireAdmin, C.enlaceTelegram);
router.post('/telegram/desvincular', requireAuth, requireAdmin, C.desvincularTelegram);

module.exports = router;
