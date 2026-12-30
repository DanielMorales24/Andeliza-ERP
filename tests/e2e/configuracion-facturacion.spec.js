// Foco: CONFIGURACIÓN DE LA FACTURACIÓN (Fase B1) en un navegador real: la dueña registra una sucursal con su
// caja, la elige para facturar y ve en pantalla lo que respondió el servidor, también cuando la rechaza.
const { test, expect } = require('@playwright/test');
const B = require('../soporte/base');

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
