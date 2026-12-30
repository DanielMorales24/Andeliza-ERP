// Foco: CONFIGURACIÓN DE LA FACTURACIÓN (Fase B1) en un navegador real: la dueña registra una sucursal con su
// caja, la elige para facturar y ve en pantalla lo que respondió el servidor, también cuando la rechaza.
const { test, expect } = require('@playwright/test');
const B = require('../soporte/base');
const A = require('./asistente');

// La marca «Predeterminado» de un punto (siempre está en el DOM: x-show solo la oculta)
const marca = (page, prefijo) => page.locator(`[data-punto="${prefijo}"]`).getByText('Predeterminado', { exact: true });

test.afterAll(async () => { await B.cerrar(); });

test('registra una sucursal con su punto de emisión, lo elige y no puede desactivarlo', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Usuario').fill('admin');
  await page.getByLabel('Contraseña', { exact: true }).fill('Pruebas.2026');
  await page.getByRole('button', { name: 'Acceder' }).click();
  await page.goto('/configuracion');
  await page.getByRole('link', { name: 'Facturación' }).click();
  await expect(page).toHaveURL(/\/configuracion\/facturacion$/);
  await expect(marca(page, '000-001')).toBeVisible();

  await page.getByRole('button', { name: 'Nuevo establecimiento' }).click();
  const ventana = page.getByRole('dialog', { name: 'Nuevo establecimiento' });
  await ventana.getByLabel('Código (tres dígitos)').fill('001');
  await ventana.getByLabel('Nombre').fill('Sucursal Centro');
  await ventana.getByRole('button', { name: 'Guardar' }).click();
  await expect(ventana.getByRole('alert')).toHaveText(/necesita su dirección/);
  await ventana.getByLabel('Dirección').fill('Barrio El Centro');
  await ventana.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('[data-establecimiento="001"]')).toContainText('Barrio El Centro');

  await page.getByRole('button', { name: 'Agregar un punto de emisión al establecimiento 001' }).click();
  const punto = page.getByRole('dialog', { name: 'Nuevo punto de emisión en 001 Sucursal Centro' });
  await punto.getByLabel('Código (tres dígitos)').fill('001');
  await punto.getByLabel('Nombre').fill('Caja 1');
  await punto.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('button', { name: 'Usar 001-001 como predeterminado' }).click();
  await expect(marca(page, '001-001')).toBeVisible();
  await expect(marca(page, '000-001')).toBeHidden();

  await page.getByRole('button', { name: 'Editar el punto de emisión 001-001' }).click();
  const edicion = page.getByRole('dialog', { name: 'Editar punto de emisión' });
  await edicion.getByLabel('Activo').uncheck();
  await edicion.getByRole('button', { name: 'Guardar' }).click();
  await expect(edicion.getByRole('alert')).toHaveText(/es el predeterminado/);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/facturacion.png`, fullPage: true });
  await edicion.getByRole('button', { name: 'Cancelar' }).click();

  // Cada campo de la pantalla tiene su etiqueta
  const sinEtiqueta = await page.evaluate(() => [...document.querySelectorAll('input, select, textarea')]
    .filter((el) => el.type !== 'hidden' && (!el.labels || el.labels.length === 0)).map((el) => el.id || el.outerHTML.slice(0, 80)));
  expect(sinEtiqueta).toEqual([]);

  // Dejar la base como estaba para las demás pruebas
  await page.getByRole('button', { name: 'Usar 000-001 como predeterminado' }).click();
  await expect(marca(page, '000-001')).toBeVisible();
});

test('registra su CAI y la caja factura con él; una venta puede salir como comprobante interno', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Usuario').fill('admin');
  await page.getByLabel('Contraseña', { exact: true }).fill('Pruebas.2026');
  await page.getByRole('button', { name: 'Acceder' }).click();
  await page.goto('/configuracion/facturacion');

  await page.getByRole('button', { name: 'Nuevo CAI' }).click();
  const ventana = page.getByRole('dialog', { name: 'Nuevo CAI' });
  await ventana.getByLabel('CAI', { exact: true }).fill('aaaaaa-bbbbbb-cccccc-dddddd-eeeeee-ff');
  await ventana.getByLabel('Rango autorizado: desde').fill('001-001-01-00000001');
  await ventana.getByLabel('Rango autorizado: hasta').fill('000-001-01-00000500');
  await ventana.getByLabel('Fecha límite de emisión').fill('2099-12-31');
  await ventana.getByRole('button', { name: 'Guardar y activar' }).click();
  await expect(ventana.getByRole('alert')).toHaveText(/no es del punto de emisión elegido/);
  await ventana.getByLabel('Rango autorizado: desde').fill('000-001-01-00000001');
  await ventana.getByRole('button', { name: 'Guardar y activar' }).click();
  await expect(page.getByText('La siguiente es 000-001-01-00000001.')).toBeVisible();
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/cai.png`, fullPage: true });

  // La caja: por defecto factura fiscal; después, una interna
  const vender = async () => {
    await page.getByRole('button', { name: /^Agregar Producto para la prueba de punta a punta/ }).click();
  };
  await page.goto('/pos');
  await vender();
  const carrito = page.getByRole('complementary', { name: 'Venta actual' });
  await expect(carrito.getByRole('radio', { name: 'Factura fiscal' })).toHaveAttribute('aria-checked', 'true');
  await expect(carrito.getByText('Factura 000-001-01-00000001')).toBeVisible();
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/pos-fiscal.png` });
  await A.abrirCobro(page);
  await A.completarCobro(page, { metodo: 'Efectivo' });
  await A.botonCobrarFinal(page).click();
  await expect(A.comprobante(page).getByText('Factura fiscal (CAI)')).toBeVisible();
  await expect(A.comprobante(page).getByText('No. 000-001-01-00000001')).toBeVisible();

  await page.goto('/pos');
  await vender();
  await carrito.getByRole('radio', { name: 'Comprobante interno' }).click();
  await expect(carrito.getByText(/^Comprobante interno INT-\d{6}$/)).toBeVisible();
  await A.abrirCobro(page);
  await A.completarCobro(page, { metodo: 'Efectivo' });
  await A.botonCobrarFinal(page).click();
  await expect(A.comprobante(page).getByText(/^No\. INT-\d{6}$/)).toBeVisible();

  // Apagar el CAI: las demás pruebas cobran con comprobante interno
  await page.goto('/configuracion/facturacion');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /^Apagar el CAI/ }).click();
  await expect(page.getByText(/Las ventas salen con comprobante interno/)).toBeVisible();
});
