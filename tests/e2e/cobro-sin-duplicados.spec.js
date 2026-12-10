// Foco: COBRO SIN DUPLICADOS (idempotencia del punto de venta), en un navegador real.
// Cada cobro lleva una clave; si el servidor ya recibió esa clave, devuelve la venta que existe en lugar de
// crear otra. La clave tiene que sobrevivir a recargar la página: si el cobro llegó al servidor pero la
// respuesta se perdió (se cayó la red) y la persona recarga, el reintento debe usar LA MISMA clave.
//   1. La venta sí llegó, se perdió la respuesta, se recarga: el reintento usa la misma clave y no duplica.
//      Después del cobro exitoso, la siguiente venta lleva una clave nueva.
//   2. Igual, pero al recargar el stock ya no alcanza (bajó por esa misma venta): el carrito se ajusta solo
//      y la clave se conserva, así que no se cobra "lo que quedó" como otra venta.
//   3. El cobro no llegó y la persona cambia el carrito: es otro cobro, la clave se renueva.
//   4. La venta en efectivo sí llegó y la persona cambia a Tarjeta antes de reintentar: la clave se conserva y
//      el servidor devuelve la venta que ya existía (en efectivo, con el aviso), sin registrar otra.
//   5. El cobro no llegó y la persona cambia el cliente, el crédito y el vencimiento: la clave se conserva y la
//      venta se registra una sola vez, con esos datos nuevos.
const { test, expect } = require('@playwright/test');
const B = require('../soporte/base');

// Sin Service Worker: no toca los cobros (POST, ruta privada), y así page.route ve cada petición sin intermediario
test.use({ serviceWorkers: 'block' });

test.afterAll(async () => { await B.cerrar(); });

const FORMATO_CLAVE = /^[A-Za-z0-9_-]{8,64}$/;   // el mismo que exige el servidor (controllers/pos.js)

async function entrar(page) {
  await page.goto('/login');
  await page.getByLabel('Usuario').fill('admin');
  await page.getByLabel('Contraseña', { exact: true }).fill('Pruebas.2026');
  await page.getByRole('button', { name: 'Acceder' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

// El carrito guardado en el navegador (o null si no hay)
const llaveCarrito = async () => 'pos:carrito:' + await B.idUsuario('admin');
const carritoGuardado = (page, llave) => page.evaluate((k) => JSON.parse(window.localStorage.getItem(k)), llave);

const contarVentas = async () => Number(await B.valor('SELECT COUNT(*) FROM ventas'));
const ventasConClave = async (clave) => Number(await B.valor('SELECT COUNT(*) FROM ventas WHERE clave_cliente = $1', [clave]));

// El cobro llega al servidor y se registra, pero la respuesta nunca vuelve al navegador (se cayó la red)
async function perderRespuesta(page) {
  const claves = [];
  await page.route('**/pos/cobrar', async (route) => {
    claves.push(route.request().postDataJSON().clave);
    await route.fetch();
    await route.abort('internetdisconnected');
  });
  return claves;
}

// El cobro ni siquiera llega al servidor
async function sinConexion(page) {
  const claves = [];
  await page.route('**/pos/cobrar', async (route) => {
    claves.push(route.request().postDataJSON().clave);
    await route.abort('internetdisconnected');
  });
  return claves;
}

// Toca Cobrar y devuelve la clave que se envió
async function cobrar(page) {
  const [peticion] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith('/pos/cobrar') && r.method() === 'POST'),
    page.getByRole('button', { name: /^Cobrar L/ }).click(),
  ]);
  return peticion.postDataJSON().clave;
}

const avisoSinConfirmar = (page) => page.getByRole('alert').filter({ hasText: 'No se pudo confirmar la venta por la conexión' });

test('la clave sobrevive a recargar: la venta que sí llegó no se cobra dos veces y la siguiente lleva clave nueva', async ({ page }) => {
  // Preparar
  const llave = await llaveCarrito();
  const stockAntes = await B.stockProducto('E2E-001');
  const ventasAntes = await contarVentas();
  await entrar(page);
  await page.goto('/pos');
  await page.getByRole('button', { name: /^Agregar Producto para la prueba de punta a punta/ }).click();
  await page.getByRole('radio', { name: 'Efectivo' }).click();

  // Actuar: cobrar; la venta se registra pero la respuesta se pierde
  const enviadas = await perderRespuesta(page);
  await page.getByRole('button', { name: /^Cobrar L/ }).click();
  await expect(avisoSinConfirmar(page)).toBeVisible();
  const clave = enviadas[0];

  // Comprobar: la venta existe y la clave quedó guardada junto al carrito ANTES de recargar
  expect(clave).toMatch(FORMATO_CLAVE);
  expect(await ventasConClave(clave)).toBe(1);
  expect((await carritoGuardado(page, llave)).clave).toBe(clave);

  // Actuar: recargar la página (la persona no sabe si se cobró) y volver a cobrar
  await page.unroute('**/pos/cobrar');
  await page.reload();
  await expect(page.getByText('Recuperé la venta que tenías en curso.')).toBeVisible();
  expect((await carritoGuardado(page, llave)).clave).toBe(clave);
  const reintento = await cobrar(page);

  // Comprobar: misma clave, el servidor devolvió la venta que ya existía; una sola venta y el stock bajó una vez
  expect(reintento).toBe(clave);
  await expect(page.getByRole('status').filter({ hasText: 'Venta registrada' })).toBeVisible();
  expect(await ventasConClave(clave)).toBe(1);
  expect(await contarVentas()).toBe(ventasAntes + 1);
  expect(await B.stockProducto('E2E-001')).toBe(stockAntes - 1);
  expect(await carritoGuardado(page, llave)).toBeNull();   // el cobro terminó: no queda nada guardado

  // Actuar: la venta siguiente
  await page.getByRole('button', { name: /^Agregar Producto para la prueba de punta a punta/ }).click();
  const siguiente = await cobrar(page);

  // Comprobar: otra clave, otra venta
  await expect(page.getByRole('status').filter({ hasText: 'Venta registrada' })).toBeVisible();
  expect(siguiente).toMatch(FORMATO_CLAVE);
  expect(siguiente).not.toBe(clave);
  expect(await contarVentas()).toBe(ventasAntes + 2);
});

test('si al recargar el stock ya no alcanza (bajó por esa misma venta), se conserva la clave y no se cobra lo que quedó', async ({ page }) => {
  // Preparar: 30 gorras de 40 en el carrito
  const llave = await llaveCarrito();
  const stockAntes = await B.stockProducto('PRU-GOR');
  const ventasAntes = await contarVentas();
  await entrar(page);
  await page.goto('/pos');
  await page.getByRole('button', { name: /^Agregar Gorra de prueba/ }).click();
  const cantidadGorras = page.getByLabel('Cantidad de Gorra de prueba');
  await cantidadGorras.fill('30');
  await cantidadGorras.press('Enter');
  await expect(cantidadGorras).toHaveValue('30');

  // Actuar: la venta de 30 se registra (quedan 10) pero la respuesta se pierde; se recarga
  const enviadas = await perderRespuesta(page);
  await page.getByRole('button', { name: /^Cobrar L/ }).click();
  await expect(avisoSinConfirmar(page)).toBeVisible();
  const clave = enviadas[0];
  expect(await B.stockProducto('PRU-GOR')).toBe(stockAntes - 30);
  await page.unroute('**/pos/cobrar');
  await page.reload();

  // Comprobar: el carrito se ajustó a lo que hay, pero la clave sigue siendo la del cobro que ya llegó
  await expect(page.getByText(/Recuperé la venta que tenías en curso\..*solo quedan 10/)).toBeVisible();
  await expect(cantidadGorras).toHaveValue('10');
  expect((await carritoGuardado(page, llave)).clave).toBe(clave);

  // Actuar: volver a cobrar
  const reintento = await cobrar(page);

  // Comprobar: el servidor devolvió la venta de 30 que ya existía; no se cobraron otras 10
  expect(reintento).toBe(clave);
  const exito = page.getByRole('status').filter({ hasText: 'Venta registrada' });
  await expect(exito).toBeVisible();
  await expect(exito.getByText('30 × Gorra de prueba')).toBeVisible();
  expect(await contarVentas()).toBe(ventasAntes + 1);
  expect(await B.stockProducto('PRU-GOR')).toBe(stockAntes - 30);
});

test('si el cobro no llegó y la persona cambia el carrito, es otro cobro: la clave se renueva', async ({ page }) => {
  // Preparar
  const llave = await llaveCarrito();
  const ventasAntes = await contarVentas();
  await entrar(page);
  await page.goto('/pos');
  await page.getByRole('button', { name: /^Agregar Medias de prueba/ }).click();

  // Actuar: el cobro no llega al servidor
  const enviadas = await sinConexion(page);
  await page.getByRole('button', { name: /^Cobrar L/ }).click();
  await expect(avisoSinConfirmar(page)).toBeVisible();
  const primera = enviadas[0];
  expect((await carritoGuardado(page, llave)).clave).toBe(primera);

  // Actuar: la persona agrega una unidad (cambia lo que se cobra) y cobra con la red de vuelta
  await page.getByRole('button', { name: 'Agregar una unidad de Medias de prueba' }).click();
  expect((await carritoGuardado(page, llave)).clave).toBeNull();
  await page.unroute('**/pos/cobrar');
  const segunda = await cobrar(page);

  // Comprobar: clave nueva y una sola venta (la primera nunca existió)
  await expect(page.getByRole('status').filter({ hasText: 'Venta registrada' })).toBeVisible();
  expect(segunda).toMatch(FORMATO_CLAVE);
  expect(segunda).not.toBe(primera);
  expect(await ventasConClave(primera)).toBe(0);
  expect(await ventasConClave(segunda)).toBe(1);
  expect(await contarVentas()).toBe(ventasAntes + 1);
});

test('cambiar el método de pago después de un cobro cortado conserva la clave: no se registra una segunda venta', async ({ page }) => {
  // Preparar
  const llave = await llaveCarrito();
  const stockAntes = await B.stockProducto('PRU-CAM');
  const ventasAntes = await contarVentas();
  await entrar(page);
  await page.goto('/pos');
  await page.getByRole('button', { name: /^Agregar Camiseta de prueba/ }).click();
  await page.getByRole('radio', { name: 'Efectivo' }).click();

  // Actuar: la venta en efectivo se registra, pero la respuesta se pierde
  const enviadas = await perderRespuesta(page);
  await page.getByRole('button', { name: /^Cobrar L/ }).click();
  await expect(avisoSinConfirmar(page)).toBeVisible();
  const clave = enviadas[0];
  expect(await ventasConClave(clave)).toBe(1);

  // Actuar: la persona cambia a Tarjeta y vuelve a cobrar con la red de vuelta
  await page.unroute('**/pos/cobrar');
  await page.getByRole('radio', { name: 'Tarjeta' }).click();
  await expect(page.getByRole('radio', { name: 'Tarjeta' })).toHaveAttribute('aria-checked', 'true');
  expect(await carritoGuardado(page, llave)).toMatchObject({ clave, metodo: 'tarjeta' });
  const reintento = await cobrar(page);

  // Comprobar: misma clave; el servidor devolvió la venta del primer intento tal como quedó (en efectivo) y lo avisa
  expect(reintento).toBe(clave);
  const exito = page.getByRole('status').filter({ hasText: 'Venta registrada' });
  await expect(exito).toBeVisible();
  await expect(exito.locator('[data-exito-repetida]')).toBeVisible();
  await expect(exito.locator('[data-exito-metodo]')).toHaveText('Pagó con Efectivo');
  expect(await ventasConClave(clave)).toBe(1);
  expect(await contarVentas()).toBe(ventasAntes + 1);
  expect(await B.stockProducto('PRU-CAM')).toBe(stockAntes - 1);
  expect(await B.valor('SELECT metodo_pago FROM ventas WHERE clave_cliente = $1', [clave])).toBe('efectivo');
});

test('cambiar el cliente, el crédito o el vencimiento tampoco cambia la clave; si el cobro no había llegado, se registra con esos datos', async ({ page }) => {
  // Preparar
  const llave = await llaveCarrito();
  const ventasAntes = await contarVentas();
  const cliente = Number(await B.valor("SELECT id FROM clientes WHERE nombre = 'Cliente de Pruebas'"));
  await entrar(page);
  await page.goto('/pos');
  await page.getByRole('button', { name: /^Agregar Camiseta de prueba/ }).click();

  // Actuar: el cobro de contado no llega al servidor
  const enviadas = await sinConexion(page);
  await page.getByRole('button', { name: /^Cobrar L/ }).click();
  await expect(avisoSinConfirmar(page)).toBeVisible();
  const clave = enviadas[0];

  // Actuar: la persona elige el cliente (se equivoca, lo quita y lo vuelve a elegir), lo deja pendiente de pago,
  // toca el plazo de 30 días y al final escribe otra fecha. Ninguno de esos cambios renueva la clave.
  const elegirCliente = async () => {
    await page.getByRole('combobox', { name: 'Cliente' }).fill('Cliente de Pruebas');
    await page.getByRole('option', { name: /Cliente de Pruebas/ }).click();
  };
  const claveGuardada = async () => (await carritoGuardado(page, llave)).clave;
  await elegirCliente();
  expect(await claveGuardada()).toBe(clave);
  await page.getByRole('button', { name: 'Quitar', exact: true }).click();
  expect(await claveGuardada()).toBe(clave);
  await elegirCliente();
  await page.getByLabel(/Dejar pendiente de pago/).check();
  expect(await claveGuardada()).toBe(clave);
  await page.getByRole('button', { name: '30 días' }).click();
  expect(await claveGuardada()).toBe(clave);
  const vence = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await page.getByLabel('Vence el (opcional)').fill(vence);
  expect(await carritoGuardado(page, llave)).toMatchObject({ clave, cliente_id: cliente, pendiente: true, fecha_venc: vence });
  await page.unroute('**/pos/cobrar');
  const reintento = await cobrar(page);

  // Comprobar: misma clave y una sola venta, nueva (el primer intento nunca existió), al crédito, con el cliente y la fecha
  expect(reintento).toBe(clave);
  const exito = page.getByRole('status').filter({ hasText: 'Venta registrada' });
  await expect(exito).toBeVisible();
  await expect(exito.getByText('Pendiente de pago', { exact: true })).toBeVisible();
  await expect(exito.getByText('Cliente de Pruebas')).toBeVisible();
  await expect(exito.locator('[data-exito-repetida]')).toBeHidden();
  expect(await ventasConClave(clave)).toBe(1);
  expect(await contarVentas()).toBe(ventasAntes + 1);
  const venta = (await B.consulta('SELECT estado, fecha_vencimiento::text AS vence FROM ventas WHERE clave_cliente = $1', [clave]))[0];
  expect(venta).toEqual({ estado: 'P', vence });
});
