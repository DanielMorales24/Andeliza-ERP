// Foco: LA FACTURA DEL PROVEEDOR (Fase B1) en un navegador real: la persona copia la factura con su CAI, ajusta
// un centavo del ISV para que calce, la registra y después la anula.
const { test, expect } = require('@playwright/test');
const B = require('../soporte/base');
const A = require('./asistente');

test.afterAll(async () => { await B.cerrar(); });

test('registra una factura con CAI, ajusta su ISV y anula la compra', async ({ page }) => {
  await B.consulta("INSERT INTO productos (nombre, sku, precio_compra, precio_venta, stock) VALUES ('Tela E2E', 'E2E-TEL', 50, 90, 0) ON CONFLICT DO NOTHING");
  await A.entrar(page);
  await page.goto('/finanzas/movimientos?nuevo=compra');
  const f = page.getByRole('dialog', { name: 'Nueva compra de inventario' });
  await f.getByLabel('Agregar producto').fill('Tela E2E');
  await f.getByRole('button', { name: /^Tela E2E/ }).click();
  await f.getByLabel('Cantidad de Tela E2E').fill('3');
  await f.getByLabel('Costo de Tela E2E').fill('33.35');
  await expect(f.getByText('L 100.05').last()).toBeVisible();                   // sin CAI: lo escrito es todo lo que se pagó
  await f.getByLabel('La factura tiene CAI: separar su ISV').check();
  await expect(f.getByText('L 115.06')).toBeVisible();
  await f.getByRole('button', { name: 'Registrar compra' }).click();
  await expect(f.getByRole('alert')).toHaveText(/necesita el proveedor, el número y el CAI/);
  await f.getByLabel('Proveedor', { exact: true }).selectOption({ label: 'Proveedor de Pruebas' });
  await f.getByLabel(/^Número de la factura/).fill('000-002-01-00000777');
  await f.getByLabel('CAI del proveedor').fill('ABCDEF-123456-ABCDEF-123456-ABCDEF-12');
  await f.getByLabel(/^ISV 15 %/).fill('15.00');
  await f.getByLabel(/^ISV 15 %/).blur();
  await expect(f.getByText('L 115.05')).toBeVisible();
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/compra.png` });
  await f.getByRole('button', { name: 'Registrar compra' }).click();
  await expect(f).toBeHidden();
  const [c] = await B.consulta('SELECT id, subtotal::float, impuesto::float, total::float, acredita_isv FROM compras ORDER BY id DESC LIMIT 1');
  expect(c).toMatchObject({ subtotal: 100.05, impuesto: 15, total: 115.05, acredita_isv: true });

  await expect(page.getByText('Factura 000-002-01-00000777').first()).toBeVisible();
  await page.getByRole('button', { name: `Anular Compra #${c.id}` }).click();
  const anular = page.getByRole('dialog', { name: 'Anular registro' });
  await expect(anular.getByText('¿Anular esta compra?')).toBeVisible();
  await anular.getByLabel(/^Motivo/).fill('Factura mal copiada');
  await anular.getByRole('button', { name: 'Sí, anular' }).click();
  await expect(anular).toBeHidden();
  expect(await B.valor("SELECT stock::float FROM productos WHERE sku = 'E2E-TEL'")).toBe(0);
});
