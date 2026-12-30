const config = require('../client.config');
const V = require('../utils/validar');
const Productos = require('../models/productos');
const Categorias = require('../models/categorias');
const Proveedores = require('../models/proveedores');
const Impuestos = require('../models/impuestos');
const Storage = require('../services/storageService');
const { noEncontrada } = require('../utils/errores');

const Catalogo = require('../utils/catalogo');
const { variantes: usaVariantes, productosCompuestos: usaKits } = config.funcionalidades;

// Lo que este negocio tiene activo del catálogo maestro (se carga en cada petición)
const activo = (res) => res.locals.negocioActual.catalogo;

// Los tipos de variante de un producto: los activos y, además, los que sus variantes ya usan aunque
// hoy estén desactivados. Así un producto existente no pierde nada al editarlo.
function tiposDe(cat, variantes) {
  const usados = [...new Set((variantes || []).flatMap((v) => Object.keys(v.atributos || {})))];
  return [...cat.tiposVariante, ...usados.filter((t) => !cat.tiposVariante.includes(t))];
}

const productoVacio = (cat) => ({
  id: null, sku: '', nombre: '', categoria_id: '', proveedor_id: '',
  precio_compra: 0, precio_venta: 0, unidad: cat.unidades[0], stock: 0, stock_minimo: 0,
  descripcion: '', imagen_url: null, es_compuesto: false, activo: true,
});

async function index(req, res, next) {
  try {
    const filas = await Productos.listar();
    res.render('inventario/index', { titulo: 'Inventario', filas });
  } catch (err) {
    next(err);
  }
}

async function formulario(req, res, next) {
  try {
    const id = req.params.id ? Number(req.params.id) : null;
    const cat = activo(res);
    let producto = productoVacio(cat);
    let variantes = [];
    let componentes = [];

    if (id) {
      const existente = await Productos.obtener(id);
      if (!existente) return noEncontrada(req, res, 'No se encontró el producto.');
      ({ producto, variantes, componentes } = existente);
    }

    const [categorias, proveedores, candidatosKit, isv] = await Promise.all([
      Categorias.listar(),
      Proveedores.listar(),
      usaKits ? Productos.candidatosKit(id) : [],
      Impuestos.reglas(),
    ]);
    if (!id) producto.impuesto_id = isv.impuestos.find((i) => i.clave === isv.porDefecto).id;

    // Las inactivas no se ofrecen, salvo la que ya tiene este producto
    const ofrecer = (lista, actual) => lista
      .filter((x) => x.activo || x.id === actual)
      .map((x) => ({ id: x.id, nombre: x.nombre }));

    const tipos = tiposDe(cat, variantes);
    const datos = {
      id,
      producto,
      impuestos: Impuestos.paraProductos(isv),   // vacío si el negocio no está registrado: no hay nada que elegir
      preciosIncluyenISV: isv.incluidos,
      variantes,
      componentes,
      candidatosKit,
      categorias: ofrecer(categorias, producto.categoria_id),
      proveedores: ofrecer(proveedores, producto.proveedor_id),
      // Solo las activas. Si este producto tenía una que hoy está desactivada, se ofrece marcada "(inactiva)"
      unidades: Catalogo.unidadesParaFormulario(cat.unidades, producto.unidad),
      tiposVariante: tipos,
      tiposInactivos: tipos.filter((t) => !cat.tiposVariante.includes(t)),
      nombresTipos: Object.fromEntries(tipos.map((t) => [t, Catalogo.nombreDe('tiposVariante', t)])),
      opcionesVariante: Object.fromEntries(tipos.map((t) => [t, cat.tiposVariante.includes(t) ? (cat.opcionesVariante[t] || []) : []])),
      opcionesMaestras: Object.fromEntries(tipos.map((t) => [t, Catalogo.opcionesMaestras(t)])),
      funcionalidades: { variantes: usaVariantes, kits: usaKits },
    };

    res.render('inventario/form', { titulo: id ? 'Editar producto' : 'Nuevo producto', datos });
  } catch (err) {
    next(err);
  }
}

// "ALG" para valores largos ("Local" -> "LOC"), tal cual para los cortos ("XL")
const abreviar = (valor) => (valor.length <= 3 ? valor : valor.slice(0, 3)).toUpperCase().replace(/\s+/g, '');

function normalizarVariantes(crudo, skuProducto, tiposVariante) {
  if (!Array.isArray(crudo)) throw new V.ErrorValidacion('Las variantes no tienen un formato válido.');
  if (crudo.length > 300) throw new V.ErrorValidacion('Un producto no puede tener más de 300 variantes.');

  const vistos = new Set();
  return crudo.map((v, i) => {
    const atributos = {};
    for (const tipo of tiposVariante) {
      const valor = V.texto(v.atributos && v.atributos[tipo]);
      if (valor) atributos[tipo] = V.limitar(valor, `El valor de ${tipo}`, 40);
    }

    const nombre = tiposVariante.map((t) => atributos[t]).filter(Boolean).join(' / ');
    if (!nombre) throw new V.ErrorValidacion(`La variante ${i + 1} necesita al menos ${tiposVariante.join(' o ')}.`);

    if (vistos.has(nombre.toLowerCase())) throw new V.ErrorValidacion(`La variante "${nombre}" está repetida.`);
    vistos.add(nombre.toLowerCase());

    // Si no trae SKU y el producto sí, se arma: CAM-RMA-M-LOC
    let sku = V.opcional(v.sku, `El SKU de "${nombre}"`, 50);
    if (!sku && skuProducto) {
      sku = [skuProducto, ...tiposVariante.map((t) => atributos[t]).filter(Boolean).map(abreviar)].join('-').slice(0, 50);
    }

    return {
      id: V.idOpcional(v.id, 'La variante'),
      sku,
      nombre_variante: nombre,
      atributos,
      stock: V.numero(v.stock, `El stock de "${nombre}"`),
      stock_minimo: V.numero(v.stock_minimo, `El stock mínimo de "${nombre}"`),
    };
  });
}

function normalizarComponentes(crudo) {
  if (!Array.isArray(crudo)) throw new V.ErrorValidacion('Los componentes no tienen un formato válido.');
  if (crudo.length === 0) throw new V.ErrorValidacion('Un kit necesita al menos un componente.');

  const vistos = new Set();
  return crudo.map((c) => {
    const productoId = V.idOpcional(c.producto_id, 'El componente');
    if (!productoId) throw new V.ErrorValidacion('Hay un componente sin producto.');
    if (vistos.has(productoId)) throw new V.ErrorValidacion('Un producto está repetido en los componentes del kit.');
    vistos.add(productoId);
    return { producto_id: productoId, cantidad: V.numero(c.cantidad, 'La cantidad del componente', { min: 0.01, defecto: 1 }) };
  });
}

async function guardar(req, res, next) {
  let urlNueva = null;
  try {
    const id = req.params.id ? Number(req.params.id) : null;
    const b = req.body;

    let actual = null;
    if (id) {
      actual = await Productos.obtenerBasico(id);
      if (!actual) return res.status(404).json({ error: 'El producto ya no existe.' });
    }

    // Se puede elegir una unidad activa. Una desactivada solo vale si es la que el producto ya tenía.
    const cat = activo(res);
    const unidades = cat.unidades;
    const unidad = V.texto(b.unidad) || unidades[0];
    if (!unidades.includes(unidad) && !(actual && actual.unidad === unidad)) {
      throw new V.ErrorValidacion(Catalogo.unidad(unidad)
        ? `La unidad "${Catalogo.nombreUnidad(unidad)}" está desactivada. Actívala en Configuración o elige otra.`
        : 'La unidad no es válida.');
    }

    const datos = {
      sku: V.opcional(b.sku, 'El SKU', 50),
      nombre: V.requerido(b.nombre, 'El nombre', 200),
      categoria_id: V.idOpcional(b.categoria_id, 'La categoría'),
      proveedor_id: V.idOpcional(b.proveedor_id, 'El proveedor'),
      precio_compra: V.numero(b.precio_compra, 'El precio de compra'),
      precio_venta: V.numero(b.precio_venta, 'El precio de venta'),
      impuesto_id: V.idOpcional(b.impuesto_id, 'El impuesto'),   // las reglas (régimen y catálogo) las aplica la base
      unidad,
      stock: V.numero(b.stock, 'El stock'),
      stock_minimo: V.numero(b.stock_minimo, 'El stock mínimo'),
      descripcion: V.opcional(b.descripcion, 'La descripción', 2000),
      es_compuesto: usaKits && V.booleano(b.es_compuesto),
      activo: V.booleano(b.activo, true),
    };

    const previas = usaVariantes && id ? ((await Productos.obtener(id)) || { variantes: [] }).variantes : [];
    let variantes = usaVariantes ? normalizarVariantes(V.json(b.variantes, 'Las variantes'), datos.sku, tiposDe(cat, previas)) : [];
    if (datos.es_compuesto && variantes.length) {
      throw new V.ErrorValidacion('Un producto no puede tener variantes y ser un kit a la vez.');
    }
    if (datos.es_compuesto) variantes = [];
    const componentes = datos.es_compuesto ? normalizarComponentes(V.json(b.componentes, 'Los componentes')) : [];

    // Imagen: se sube al final de las validaciones para no dejar archivos huérfanos
    const quitar = V.booleano(b.quitar_imagen);
    if (req.file) urlNueva = await Storage.subirImagen(req.file);   // valida tipo, peso y contenido antes de subir
    const imagen = { cambiar: Boolean(req.file) || quitar, url: urlNueva };

    const resultado = await Productos.guardar(id, datos, variantes, componentes, imagen);

    // Con await: en serverless una tarea suelta puede quedar cortada al responder
    if (imagen.cambiar && resultado.imagenAnterior) await Storage.eliminarImagen(resultado.imagenAnterior);

    res.status(id ? 200 : 201).json({ ok: true, id: resultado.id });
  } catch (err) {
    if (urlNueva) await Storage.eliminarImagen(urlNueva); // la base falló: se borra lo subido
    next(err);
  }
}

async function cambiarActivo(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!(await Productos.cambiarActivo(id, V.booleano(req.body.activo)))) {
      return res.status(404).json({ error: 'No se encontró el producto.' });
    }
    res.json({ ok: true, fila: await Productos.obtenerLista(id) });
  } catch (err) {
    next(err);
  }
}

module.exports = { index, formulario, guardar, cambiarActivo };
