// Foco: EL ISV EN PANTALLA (Fase B1) en un navegador real: la persona ve en la caja el mismo desglose que cobra
// el servidor, marca un producto como exento, vende a un cliente exonerado y cambia el régimen del negocio.
const { test, expect } = require('@playwright/test');
const B = require('../soporte/base');
const A = require('./asistente');

const carrito = (page) => page.getByRole('complementary', { name: 'Venta actual' });
const captura = (page, nombre) => (process.env.CAPTURAS ? page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, fullPage: true }) : null);

test.beforeAll(async () => {
  await B.consulta("INSERT INTO clientes (nombre, tipo, rtn) VALUES ('Escuela Exonerada E2E', 'empresa', '08011999000099') ON CONFLICT DO NOTHING");
  await B.consulta("INSERT INTO productos (nombre, sku, precio_compra, precio_venta, stock) VALUES ('Libro de texto E2E', 'E2E-LIB', 60, 100, 30), ('Mochila E2E', 'E2E-MOC', 120, 200, 30) ON CONFLICT DO NOTHING");
  await B.consulta("INSERT INTO configuracion_fiscal (cai, punto_emision_id, rango_inicio, rango_fin, primer_numero, numero_actual, fecha_limite) SELECT 'FFFFFF-EEEEEE-DDDDDD-CCCCCC-BBBBBB-AA', punto_emision_id, 1001, 1500, 1001, 1000, hoy_negocio() + 60 FROM configuracion_negocio ON CONFLICT DO NOTHING");
});
test.afterAll(async () => {
  await B.consulta('UPDATE configuracion_fiscal SET activo = FALSE WHERE activo');   // las demás pruebas cobran sin CAI
  await B.cerrar();
});

test('un producto exento y uno gravado en la misma venta; el cliente exonerado no paga ISV', async ({ page }) => {
  await A.entrar(page);
  const libro = await B.idProducto('E2E-LIB');
  await page.goto(`/inventario/${libro}/editar`);
  await page.getByLabel('Impuesto').selectOption({ label: 'Exento' });
  await captura(page, 'producto-impuesto');
  await page.getByRole('button', { name: /^Guardar/ }).first().click();
  await expect(page).not.toHaveURL(/editar/);
  await page.waitForLoadState();

  await page.goto('/pos');
  await A.agregar(page, 'Libro de texto E2E');
  await expect(carrito(page).getByText('ISV 15 %')).toHaveCount(0);
  await A.agregar(page, 'Mochila E2E');
  await expect(carrito(page).getByText('ISV 15 %')).toBeVisible();
  await expect(carrito(page).getByRole('button', { name: 'Cobrar L 330.00' })).toBeVisible();

  await A.elegirCliente(page, 'Escuela Exonerada E2E');
  await A.abrirCobro(page);
  const asistente = page.getByRole('dialog', { name: 'Cobrar la venta' });
  await asistente.getByLabel('El cliente está exonerado del ISV').check();
  await asistente.getByLabel('Orden de compra exenta').fill('OCE-2026-15');
  await captura(page, 'cobro-exonerado');
  await A.completarCobro(page, { metodo: 'Efectivo', aviso: false });
  await A.botonCobrarFinal(page).click();
  await expect(A.comprobante(page).getByText('Factura fiscal (CAI)')).toBeVisible();
  const [v] = await B.consulta('SELECT total::float, impuesto::float, id FROM ventas ORDER BY id DESC LIMIT 1');
  expect(v).toMatchObject({ total: 300, impuesto: 0 });
  expect(await B.valor('SELECT exoneracion FROM documentos_fiscales WHERE venta_id = $1', [v.id])).toEqual({ orden_compra: 'OCE-2026-15' });

  // Si la tasa cambia con la caja abierta, no se cobra lo que nadie vio: avisa y muestra el total nuevo
  await page.goto('/pos');
  await A.agregar(page, 'Mochila E2E');
  await A.abrirCobro(page);
  await B.consulta("UPDATE productos SET precio_venta = 300 WHERE sku = 'E2E-MOC'");
  await A.completarCobro(page, { metodo: 'Efectivo' });
  await A.botonCobrarFinal(page).click();
  await expect(page.getByRole('dialog', { name: 'Cobrar la venta' }).getByRole('alert')).toHaveText(/ahora es L 345\.00/);
  await expect(page.getByRole('button', { name: 'Cobrar L 345.00' }).last()).toBeVisible();
});

test('un negocio que deja de estar registrado no cobra ISV, y vuelve a cobrarlo al registrarse', async ({ page }) => {
  await B.consulta('UPDATE configuracion_fiscal SET activo = FALSE WHERE activo');
  await A.entrar(page);
  await page.goto('/configuracion/facturacion');
  await captura(page, 'regimen');
  const cambiar = async (titulo) => {
    await page.getByRole('button', { name: 'Cambiar régimen' }).first().click();
    const ventana = page.getByRole('dialog', { name: titulo });
    await ventana.getByRole('button', { name: 'Cambiar régimen' }).click();
    await expect(ventana).toBeHidden();
  };
  await cambiar('Dejar de cobrar ISV');
  await expect(page.getByText(/no está registrado en el SAR: no cobra ISV/)).toBeVisible();
  await page.goto('/pos');
  await A.agregar(page, 'Libro de texto E2E');
  await expect(carrito(page).getByRole('button', { name: 'Cobrar L 100.00' })).toBeVisible();

  await page.goto('/configuracion/facturacion');
  await cambiar('Registrar el negocio en el SAR');
  await expect(page.getByText(/está registrado en el SAR: cobra ISV/)).toBeVisible();
  await page.getByLabel('Comprobantes internos').selectOption('no_incluir');
  await page.locator('form').filter({ hasText: 'Comprobantes internos' }).getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
  await page.goto('/pos');
  await expect(carrito(page).getByRole('button', { name: 'Cobrar L 100.00' })).toBeVisible();   // interna sin ISV
  await B.consulta("UPDATE configuracion_negocio SET isv_en_facturas_internas = 'incluir'");
});
