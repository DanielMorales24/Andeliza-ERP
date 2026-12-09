// Aplicación instalable (PWA, Semana 9): el manifiesto y la pantalla sin conexión.
//
// El manifiesto es dinámico: cada instancia es de un solo negocio (decisión D-07), así que JCL Sport se instala
// como «JCL Sport» con su color y Las Flores como «Las Flores». public/manifest.json es la base (íconos,
// pantalla completa, idioma); aquí se le ponen el nombre y el color del negocio. La ruta /manifest.json se
// registra en app.js ANTES de express.static, por eso el archivo base nunca se sirve tal cual.
const config = require('../client.config');
const Negocio = require('../models/negocio');
const { asset } = require('../utils/assets');
const BASE = require('../public/manifest.json');

const MAX_CORTO = 12;   // lo que cabe bajo el ícono en la pantalla de inicio del celular
// Palabras de enlace que no pueden quedar sueltas al final: "Negocio de" no es un nombre, "Negocio" sí
const ENLACES = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en', 'para', 'por', 'a', 'al', '&', '-']);

// "Floristería Las Flores" -> "Floristería" ; "Negocio de Pruebas" -> "Negocio" ; "JCL Sport" -> "JCL Sport" ;
// "Comercializadora" -> "Comercializa"
function nombreCorto(nombre) {
  const limpio = String(nombre || '').trim().replace(/\s+/g, ' ');
  if (limpio.length <= MAX_CORTO) return limpio;
  const palabras = [];
  for (const palabra of limpio.split(' ')) {
    if ([...palabras, palabra].join(' ').length > MAX_CORTO) break;
    palabras.push(palabra);
  }
  while (palabras.length > 1 && ENLACES.has(palabras[palabras.length - 1].toLowerCase())) palabras.pop();
  return palabras.length ? palabras.join(' ') : limpio.slice(0, MAX_CORTO);
}

// Mientras el negocio no tenga nombre propio (antes del asistente inicial) se instala como Andeliza ERP
function armarManifiesto(negocio) {
  const n = negocio || {};
  const propio = Boolean(n.nombre) && n.nombre !== config.negocio.nombre;
  return {
    ...BASE,
    name: propio ? n.nombre : BASE.name,
    short_name: propio ? nombreCorto(n.nombre) : BASE.short_name,
    description: propio ? `Sistema de gestión de ${n.nombre}: ventas, inventario, facturación y finanzas.` : BASE.description,
    theme_color: (n.colores && n.colores.primario) || BASE.theme_color,
    icons: BASE.icons.map((icono) => ({ ...icono, src: asset(icono.src) })),
  };
}

async function manifiesto(req, res, next) {
  try {
    const negocio = await Negocio.obtener();   // nunca lanza: si la base no responde, los valores de fábrica
    res.set('Cache-Control', 'no-cache');       // si el negocio cambia de nombre o de color, el navegador lo nota
    res.type('application/manifest+json').send(JSON.stringify(armarManifiesto(negocio)));
  } catch (err) {
    next(err);
  }
}

// Pantalla sin conexión: el Service Worker la guarda al instalarse y la muestra cuando no hay red.
// No usa el layout: sin internet no cargan Tailwind, Alpine ni las tipografías del CDN.
function offline(req, res) {
  res.set('Cache-Control', 'no-cache');   // es pública (solo el nombre y los colores del negocio): se puede guardar aunque haya sesión
  res.render('offline', { layout: false, titulo: 'Sin conexión' });
}

module.exports = { manifiesto, offline, armarManifiesto, nombreCorto };
