// Foco: CONFIGURACIÓN DE LA FACTURACIÓN (Fase B1) en un navegador real: la dueña registra una sucursal con su
// caja, la elige para facturar y ve en pantalla lo que respondió el servidor, también cuando la rechaza.
const { test, expect } = require('@playwright/test');
const B = require('../soporte/base');
const A = require('./asistente');

// El indicador «con qué factura sale esta venta», arriba a la derecha. Con un CAI activo es un botón; sin él, un texto
const indicador = (page) => page.locator('header [data-indicador-tipo]:visible');
const captura = async (page, nombre, opciones) => { if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, ...opciones }); };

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

test('sigue la guía, registra su CAI y la caja factura con él; el indicador dice con qué sale cada venta', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Usuario').fill('admin');
  await page.getByLabel('Contraseña', { exact: true }).fill('Pruebas.2026');
  await page.getByRole('button', { name: 'Acceder' }).click();
  // Sin CAI: la caja solo informa, no hay nada que elegir; Inicio lleva a la guía
  await page.goto('/pos');
  await expect(indicador(page)).toContainText('Factura interna');
  await expect(page.getByRole('button', { name: /Esta venta sale con/ })).toHaveCount(0);
  await captura(page, 'indicador-solo-interna');
  await page.goto('/');
  await page.getByRole('link', { name: 'Ver qué falta' }).click();
  const guia = page.locator('[data-guia]');
  await expect(guia.getByRole('heading', { name: 'Completa la configuración fiscal' })).toBeVisible();
  await expect(guia.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5');
  await expect(guia.locator('[data-dato="establecimiento"]')).toContainText('Por confirmar');
  await expect(guia.locator('[data-dato="fecha_limite"]')).toContainText('Falta');
  await captura(page, 'guia-incompleta', { fullPage: true });

  await guia.getByRole('button', { name: 'Registrar el CAI' }).click();
  const ventana = page.getByRole('dialog', { name: 'Nuevo CAI' });
  await ventana.getByLabel('CAI', { exact: true }).fill('aaaaaa-bbbbbb-cccccc-dddddd-eeeeee-ff');
  await ventana.getByLabel('Rango autorizado: desde').fill('001-001-01-00000001');
  await ventana.getByLabel('Rango autorizado: hasta').fill('000-001-01-00000500');
  await ventana.getByLabel('Fecha límite de emisión').fill('2099-12-31');
  await ventana.getByRole('button', { name: 'Guardar y activar' }).click();
  await expect(ventana.getByRole('alert')).toHaveText(/no es del punto de emisión elegido/);
  await ventana.getByLabel('Rango autorizado: desde').fill('000-001-01-00000001');
  await ventana.getByRole('button', { name: 'Guardar y activar' }).click();
  await expect(page.getByText(/La siguiente es 000-001-01-00000001\./)).toBeVisible();
  await expect(guia.getByRole('heading', { name: 'Configuración fiscal completa — puedes emitir facturas fiscales' })).toBeVisible();
  await guia.getByRole('button', { name: 'Ver los datos' }).click();
  await expect(guia.locator('[data-dato="ultimo_numero"]')).toContainText('La primera factura es la 000-001-01-00000001.');
  await captura(page, 'guia-completa', { fullPage: true });

  // La caja: por defecto factura fiscal; después, una interna
  const vender = async () => {
    await page.getByRole('button', { name: /^Agregar Producto para la prueba de punta a punta/ }).click();
  };
  await page.goto('/pos');
  await vender();
  const carrito = page.getByRole('complementary', { name: 'Venta actual' });
  await expect(indicador(page)).toContainText('Factura fiscal (CAI)');
  await expect(indicador(page)).toContainText('000-001-01-00000001');
  await captura(page, 'indicador-fiscal');
  await A.abrirCobro(page);
  await expect(A.asistente(page).locator('[data-tipo-cobro]')).toContainText('Factura fiscal (CAI) 000-001-01-00000001');
  await A.completarCobro(page, { metodo: 'Efectivo' });
  await A.botonCobrarFinal(page).click();
  await expect(A.comprobante(page).getByText('Factura fiscal (CAI)')).toBeVisible();
  await expect(A.comprobante(page).getByText('No. 000-001-01-00000001')).toBeVisible();

  await page.goto('/pos');
  await vender();
  await indicador(page).click();
  await expect(page.getByRole('radio', { name: /^Factura fiscal/ })).toBeFocused();
  await captura(page, 'indicador-opciones');
  await page.getByRole('radio', { name: /^Factura interna/ }).click();
  await expect(indicador(page)).toContainText('Factura interna');
  await expect(indicador(page)).toContainText(/INT-\d{6}/);
  await expect(carrito.locator('[data-tipo-carrito]')).toContainText(/Factura interna INT-\d{6}/);
  await captura(page, 'indicador-interna');
  await A.abrirCobro(page);
  await expect(A.asistente(page).locator('[data-tipo-cobro]')).toContainText('Factura interna');
  await captura(page, 'cobro-interna');
  await A.completarCobro(page, { metodo: 'Efectivo' });
  await A.botonCobrarFinal(page).click();
  await expect(A.comprobante(page).getByText(/^No\. INT-\d{6}$/)).toBeVisible();

  // La elección vale para una venta: la siguiente vuelve a ser fiscal. En el celular se cambia desde el carrito
  await A.comprobante(page).getByRole('button', { name: 'Nueva venta' }).click();
  await expect(indicador(page)).toContainText('Factura fiscal (CAI)');
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(indicador(page)).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await captura(page, 'indicador-celular');
  await vender();
  await page.getByRole('button', { name: /^Ver carrito/ }).click();
  await carrito.getByRole('button', { name: 'Cambiar a interna' }).click();
  await expect(carrito.locator('[data-tipo-carrito]')).toContainText('Factura interna');
  await captura(page, 'indicador-celular-carrito');
  await carrito.getByRole('button', { name: 'Cambiar a fiscal' }).click();

  // Con el CAI vencido: lo dice antes de cobrar y, si igual se intenta, el error lleva a completar los datos
  await B.consulta('SET session_replication_role = replica; UPDATE configuracion_fiscal SET fecha_limite = hoy_negocio() - 1; SET session_replication_role = origin');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await expect(indicador(page)).toContainText('No se puede emitir');
  await expect(carrito.locator('[data-tipo-carrito]')).toContainText(/El CAI venció el .* No se puede dar factura fiscal\./);
  await A.abrirCobro(page);
  await A.completarCobro(page, { metodo: 'Efectivo' });
  await A.botonCobrarFinal(page).click();
  await expect(A.asistente(page).getByRole('alert')).toContainText('ya venció');
  await captura(page, 'cobro-rechazado');
  await A.asistente(page).getByRole('link', { name: 'Completar la configuración fiscal' }).click();
  await expect(page).toHaveURL(/\/configuracion\/facturacion$/);
  await expect(guia.locator('[data-dato="fecha_limite"]')).toContainText('Venció el');
  await page.evaluate(() => window.localStorage.clear());

  // Apagar el CAI: las demás pruebas cobran con factura interna
  await page.goto('/configuracion/facturacion');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /^Apagar el CAI/ }).click();
  await expect(page.getByText(/Las ventas salen con factura interna/)).toBeVisible();
});
