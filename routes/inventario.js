const express = require('express');
const multer = require('multer');
const { requireAuth, requirePermiso, requireFuncionalidad } = require('../middlewares/auth');
const { ErrorValidacion } = require('../utils/validar');
const { TIPOS_PERMITIDOS, TAMANO_MAXIMO } = require('../services/storageService');
const controlador = require('../controllers/inventario');

// La imagen llega en memoria y se sube a Supabase Storage. La interfaz ya la reduce a 1200 px antes de enviarla.
// multer corta lo que pase de 3 MB y descarta lo que no se declare como imagen; storageService.validarImagen
// revisa después el tipo exacto, el peso y el contenido real antes de subirla.
const subida = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO, files: 1 },
  fileFilter: (req, file, cb) => {
    if (TIPOS_PERMITIDOS.includes(file.mimetype)) return cb(null, true);
    cb(new ErrorValidacion('La imagen debe ser JPG, PNG o WebP.'));
  },
});

const router = express.Router();
const g = (accion) => [requireFuncionalidad('inventario'), requireAuth, requirePermiso('inventario', accion)];

router.get('/', ...g('ver'), controlador.index);
router.get('/nuevo', ...g('crear'), controlador.formulario);
router.get('/:id(\\d+)/editar', ...g('editar'), controlador.formulario);
router.post('/', ...g('crear'), subida.single('imagen'), controlador.guardar);
router.post('/:id(\\d+)', ...g('editar'), subida.single('imagen'), controlador.guardar);
router.patch('/:id(\\d+)/activo', ...g('eliminar'), controlador.cambiarActivo);

module.exports = router;
