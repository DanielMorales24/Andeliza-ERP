// Foco: LISTO PARA EL MERCADO (Semana 9), en un navegador real.
//   1. Accesibilidad: en el acceso, el punto de venta y el formulario de producto, cada campo (input, select,
//      textarea) tiene un <label> asociado. Se revisa el DOM YA DIBUJADO por Alpine, con las filas dinámicas
//      abiertas (líneas del carrito, modal de variantes, asistente de cobro, variantes y componentes de un kit).
//   2. Service Worker: después de recorrer pantallas privadas, su caché no guarda ninguna dirección privada,
//      y sin conexión aparece la pantalla propia en lugar del error del navegador.
const { test, expect } = require('@playwright/test');
const B = require('../soporte/base');
const SW = require('../../public/sw');

test.afterAll(async () => { await B.cerrar(); });

// Campos visibles o no (x-show solo los oculta) que no tienen ninguna etiqueta <label> asociada
const camposSinEtiqueta = (page) => page.evaluate(() => [...document.querySelectorAll('input, select, textarea')]
  .filter((el) => el.type !== 'hidden')
  .filter((el) => !el.labels || el.labels.length === 0)
  .map((el) => el.id || el.name || el.outerHTML.slice(0, 120)));

async function entrar(page) {
  await page.goto('/login');
  await page.getByLabel('Usuario').fill('admin');
  await page.getByLabel('Contraseña', { exact: true }).fill('Pruebas.2026');
  await page.getByRole('button', { name: 'Acceder' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('acceso: cada campo tiene su etiqueta y la frase animada no se anuncia letra por letra', async ({ page }) => {
  await page.goto('/login');
  expect(await camposSinEtiqueta(page)).toEqual([]);
  await expect(page.getByLabel('Usuario')).toHaveAttribute('id', 'usuario');
  // El texto que se escribe letra por letra está oculto al lector de pantalla y fuera de toda región que se
  // anuncie; el lector lee la frase completa una sola vez, desde un texto fijo.
  const animada = page.locator('[x-text="texto"]');
  await expect(animada).toHaveAttribute('aria-hidden', 'true');
  expect(await animada.evaluate((el) => el.hasAttribute('aria-live') || Boolean(el.closest('[aria-live]')))).toBe(false);
  await expect(page.locator('.sr-only', { hasText: 'La información que necesitas, cuando la necesitas.' })).toHaveCount(1);
});

test('punto de venta: buscador, cantidades del carrito, modal de variantes y cliente nuevo con su etiqueta', async ({ page }) => {
  await entrar(page);
  await page.goto('/pos');

  // Preparar: una línea en el carrito y el modal de variantes abierto (sus campos solo existen así)
  await page.getByRole('button', { name: /^Agregar Producto para la prueba de punta a punta/ }).click();
  await page.getByRole('button', { name: /^Agregar Uniforme con tallas/ }).click();
  await expect(page.getByRole('dialog', { name: 'Elegir variante de Uniforme con tallas' })).toBeVisible();

  // Comprobar
  expect(await camposSinEtiqueta(page)).toEqual([]);
  await expect(page.getByLabel('Buscar producto por nombre o SKU')).toHaveAttribute('type', 'search');
  await expect(page.getByLabel('Cantidad de Producto para la prueba de punta a punta')).toHaveValue('1');
  await expect(page.getByLabel('Cantidad', { exact: true })).toHaveAttribute('id', 'mv-cantidad');

  // El asistente de cobro (Semana 10): el vencimiento del crédito también tiene su etiqueta
  await page.keyboard.press('Escape');
  await page.getByRole('complementary', { name: 'Venta actual' }).getByRole('button', { name: /^Cobrar L/ }).click();
  await page.getByRole('dialog', { name: 'Cobrar la venta' }).getByRole('radio', { name: 'Crédito', exact: true }).click();
  await expect(page.getByLabel('Vence el (opcional)')).toBeVisible();
  await expect(page.getByLabel('Vence el (opcional)')).toHaveAttribute('type', 'date');
  expect(await camposSinEtiqueta(page)).toEqual([]);
});

test('formulario de producto: variantes y componentes de un kit con su etiqueta', async ({ page }) => {
  await entrar(page);

  // Variantes: se encienden y se agrega una fila
  await page.goto('/inventario/nuevo');
  await page.getByLabel('Este producto tiene variantes').check();
  await page.getByRole('button', { name: '+ Agregar una variante' }).click();
  await expect(page.getByLabel('Talla de la variante 1')).toBeVisible();
  await expect(page.getByLabel('SKU de la variante 1')).toBeVisible();
  expect(await camposSinEtiqueta(page)).toEqual([]);

  // Kit: se enciende y se agrega un componente
  await page.goto('/inventario/nuevo');
  await page.getByLabel('Este producto es un kit').check();
  await page.getByLabel('Agregar un componente').fill('Gorra');
  await page.getByRole('button', { name: /^Gorra de prueba/ }).click();
  await expect(page.getByLabel('Cantidad de Gorra de prueba en cada kit')).toHaveValue('1');
  expect(await camposSinEtiqueta(page)).toEqual([]);
});

test('Service Worker: no guarda nada privado y, sin conexión, muestra la pantalla propia', async ({ page, context }) => {
  await entrar(page);
  // Espera a que el Service Worker controle la página y recorre pantallas privadas con él activo
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  for (const ruta of ['/pos', '/facturas', '/estadisticas', '/privacidad']) await page.goto(ruta);

  // Comprobar: lo que quedó en la caché del dispositivo
  const guardado = await page.evaluate(async () => {
    const rutas = [];
    for (const nombre of await caches.keys()) {
      const cache = await caches.open(nombre);
      for (const peticion of await cache.keys()) rutas.push(new URL(peticion.url).pathname);
    }
    return rutas;
  });
  expect(guardado).toContain('/offline');
  expect(guardado).toContain('/css/app.css');
  expect(guardado.filter((ruta) => SW.esPrivada(ruta))).toEqual([]);
  expect(guardado.filter((ruta) => !SW.esRecurso(ruta) && !SW.PAGINAS_PUBLICAS.includes(ruta))).toEqual([]);

  // Sin conexión, una pantalla privada muestra la pantalla propia (y no la copia de nada)
  await context.setOffline(true);
  await page.goto('/pos');
  await expect(page.getByRole('heading', { name: 'Sin conexión a internet' })).toBeVisible();
  await context.setOffline(false);
});
