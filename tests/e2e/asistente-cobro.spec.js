// Foco: ASISTENTE DE COBRO DEL PUNTO DE VENTA (Semana 10), en un navegador real.
// El carrito solo junta productos; «Cobrar» abre un modal que pregunta, un paso a la vez:
//   1. ¿Cómo paga el cliente? Contado o Crédito
//   2. Contado: ¿con qué paga? (Efectivo entra a Caja; Tarjeta, Transferencia o Cheque, a Bancos)
//      Crédito: ¿cuándo vence? (opcional)
//   3. ¿Avisar al cliente por Telegram? (solo si la instancia tiene bot y la venta tiene cliente)
// Los cuatro caminos del pedido, cada uno comprobado en la base, el cliente que ya está suscrito, el teclado, la clave
// del cobro y el celular. El servidor E2E tiene un bot ficticio y Telegram simulado (tests/e2e/servidor.js y
// telegram-simulado.js): ningún aviso sale a internet, pero se puede ver cuál habría salido y a qué chat.
const { test, expect } = require('@playwright/test');
const B = require('../soporte/base');
const A = require('./asistente');
const Telegram = require('./telegram-simulado');
const { normalizarTelefono } = require('../../utils/telefono');

test.use({ serviceWorkers: 'block' });

// Un cliente con celular válido que NO está suscrito: «Sí» responde «sin_suscripcion» y el comprobante ofrece el QR
const CLIENTE_CON_CELULAR = 'Cliente con celular para el aviso';

test.beforeAll(async () => {
  await B.consulta(
    "INSERT INTO clientes (nombre, tipo, telefono) SELECT $1::text, 'natural', '9988-7766' WHERE NOT EXISTS (SELECT 1 FROM clientes WHERE nombre = $1::text)",
    [CLIENTE_CON_CELULAR]
  );
});
test.afterAll(async () => { await B.cerrar(); });

// El QR de /suscripcion lo dibuja api.qrserver.com: las pruebas no salen a internet
test.beforeEach(async ({ context }) => { await context.route('https://api.qrserver.com/**', (route) => route.abort()); });

const ultimaVenta = async () => (await B.consulta(
  'SELECT id, estado, metodo_pago, fecha_vencimiento::text AS vence, clave_cliente FROM ventas ORDER BY id DESC LIMIT 1'
))[0];
// A qué cuenta de dinero entró la venta: Caja, Bancos o ninguna (crédito)
const cuentasDeDinero = async (ventaId) => (await B.lineasDePartida("p.origen_tipo = 'venta' AND p.origen_id = $1", [ventaId]))
  .filter((l) => l.clave === 'caja' || l.clave === 'bancos').map((l) => l.clave);
const contarVentas = async () => Number(await B.valor('SELECT COUNT(*) FROM ventas'));
const progreso = (page) => A.asistente(page).locator('[data-progreso-cobro]');

const SIN_SUSCRIPCION = 'No se envió el aviso: el cliente no se ha suscrito a los avisos por Telegram.';

// El QR se abre en otra pestaña: el comprobante y su PDF siguen en pantalla
async function abrirQr(page) {
  const [qr] = await Promise.all([
    page.waitForEvent('popup'),
    A.comprobante(page).getByRole('link', { name: 'Mostrar el QR para suscribirse' }).click(),
  ]);
  await expect(qr).toHaveURL(/\/suscripcion$/);
  await expect(qr.getByRole('heading', { name: 'Recibe tus avisos por Telegram' })).toBeVisible();
  await qr.close();
  await expect(A.comprobante(page)).toBeVisible();
}

test('Contado → Efectivo → no avisar: la venta queda pagada en Caja y el modal muestra el comprobante', async ({ page }) => {
  // Preparar
  await A.entrar(page);
  await page.goto('/pos');
  await A.agregar(page, 'Gorra de prueba');
  await A.elegirCliente(page, 'Cliente de Pruebas');

  // Actuar: recorrer el asistente paso a paso
  await A.abrirCobro(page);
  const m = A.asistente(page);
  await expect(progreso(page)).toHaveText('Paso 1 de 3');
  await m.getByRole('radio', { name: 'Contado', exact: true }).click();
  await expect(progreso(page)).toHaveText('Paso 2 de 3');
  const efectivo = m.getByRole('radio', { name: 'Efectivo' });
  await expect(efectivo).toHaveAccessibleDescription('Entra a Caja');
  await expect(m.getByRole('radio', { name: 'Tarjeta' })).toHaveAccessibleDescription('Entra a Bancos');
  await efectivo.click();
  await expect(progreso(page)).toHaveText('Paso 3 de 3');
  await expect(m.getByRole('radio', { name: 'No, solo registrar la venta' })).toHaveAttribute('aria-checked', 'true');   // «No» viene marcado
  const cuerpo = await A.cobrar(page);

  // Comprobar: lo que se envió, el comprobante y la base
  expect(cuerpo).toMatchObject({ pendiente: false, metodo_pago: 'efectivo', fecha_vencimiento: null, notificar_telegram: false });
  const comprobante = A.comprobante(page);
  await expect(comprobante).toBeVisible();
  await expect(comprobante.getByText('Pagada', { exact: true })).toBeVisible();
  await expect(comprobante.locator('[data-exito-metodo]')).toHaveText('Pagó con Efectivo');
  await expect(comprobante.locator('[data-exito-telegram]')).toBeHidden();
  await expect(comprobante.getByRole('link', { name: 'Imprimir PDF' })).toBeVisible();
  const venta = await ultimaVenta();
  expect(venta).toMatchObject({ estado: 'C', metodo_pago: 'efectivo', clave_cliente: cuerpo.clave });
  expect(await cuentasDeDinero(venta.id)).toEqual(['caja']);

  // «Nueva venta» cierra el modal y deja el POS listo para el siguiente cliente
  await comprobante.getByRole('button', { name: 'Nueva venta' }).click();
  await expect(comprobante).toBeHidden();
  await expect(page.getByLabel('Buscar producto por nombre o SKU')).toBeFocused();
});

test('Contado → Tarjeta → sí avisar: la venta queda registrada en Bancos y el comprobante abre /suscripcion', async ({ page }) => {
  // Preparar
  await A.entrar(page);
  await page.goto('/pos');
  await A.agregar(page, 'Medias de prueba');
  await A.elegirCliente(page, CLIENTE_CON_CELULAR);

  // Actuar
  const cuerpo = await A.cobrar(page, { metodo: 'Tarjeta', aviso: true });

  // Comprobar: la venta se registró aunque el cliente no estaba suscrito, y el comprobante lo dice
  expect(cuerpo).toMatchObject({ pendiente: false, metodo_pago: 'tarjeta', notificar_telegram: true });
  const comprobante = A.comprobante(page);
  await expect(comprobante).toBeVisible();
  await expect(comprobante.locator('[data-exito-telegram]')).toHaveText(SIN_SUSCRIPCION);
  const venta = await ultimaVenta();
  expect(venta).toMatchObject({ estado: 'C', metodo_pago: 'tarjeta', clave_cliente: cuerpo.clave });
  expect(await cuentasDeDinero(venta.id)).toEqual(['bancos']);

  // Comprobar: el QR para suscribirse
  await abrirQr(page);
});

test('Crédito → vence en 30 días → sí avisar: la venta queda pendiente con su vencimiento y el comprobante abre /suscripcion', async ({ page }) => {
  // Preparar
  const en30Dias = await B.valor("SELECT ((now() AT TIME ZONE 'America/Tegucigalpa')::date + 30)::text");
  await A.entrar(page);
  await page.goto('/pos');
  await A.agregar(page, 'Camiseta de prueba');
  await A.elegirCliente(page, CLIENTE_CON_CELULAR);

  // Actuar: a crédito no se pregunta el método, sino el vencimiento
  await A.abrirCobro(page);
  const m = A.asistente(page);
  await m.getByRole('radio', { name: 'Crédito', exact: true }).click();
  await expect(m.getByRole('heading', { name: '¿Cuándo vence el crédito?' })).toBeVisible();
  await expect(m.getByRole('radio', { name: 'Efectivo' })).toBeHidden();
  await m.getByRole('button', { name: '30 días', exact: true }).click();
  await expect(m.getByRole('button', { name: '30 días', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(m.getByText(/^Vence el \d/)).toBeVisible();
  await m.getByRole('button', { name: 'Continuar' }).click();
  await m.getByRole('radio', { name: 'Sí, enviarle el aviso' }).click();
  const cuerpo = await A.cobrar(page);

  // Comprobar
  expect(cuerpo).toMatchObject({ pendiente: true, metodo_pago: null, fecha_vencimiento: en30Dias, notificar_telegram: true });
  const comprobante = A.comprobante(page);
  await expect(comprobante).toBeVisible();
  await expect(comprobante.getByText('Pendiente de pago', { exact: true })).toBeVisible();
  await expect(comprobante.getByText(/Pasó a Cuentas por cobrar\. Vence el/)).toBeVisible();
  await expect(comprobante.locator('[data-exito-metodo]')).toBeHidden();
  await expect(comprobante.locator('[data-exito-telegram]')).toHaveText(SIN_SUSCRIPCION);
  const venta = await ultimaVenta();
  expect(venta).toMatchObject({ estado: 'P', metodo_pago: null, vence: en30Dias, clave_cliente: cuerpo.clave });
  expect(await cuentasDeDinero(venta.id)).toEqual([]);
  await abrirQr(page);
});

test('Crédito sin fecha → no avisar: la venta queda pendiente con el plazo normal del negocio', async ({ page }) => {
  // Preparar
  await A.entrar(page);
  await page.goto('/pos');
  await A.agregar(page, 'Gorra de prueba');
  await A.elegirCliente(page, 'Cliente de Pruebas');

  // Actuar
  const cuerpo = await A.cobrar(page, { credito: true, aviso: false });

  // Comprobar
  expect(cuerpo).toMatchObject({ pendiente: true, metodo_pago: null, fecha_vencimiento: null, notificar_telegram: false });
  const comprobante = A.comprobante(page);
  await expect(comprobante).toBeVisible();
  await expect(comprobante.getByText('Pendiente de pago', { exact: true })).toBeVisible();
  await expect(comprobante.getByText('Pasó a Cuentas por cobrar', { exact: false })).toBeVisible();
  await expect(comprobante.locator('[data-exito-telegram]')).toBeHidden();
  const venta = await ultimaVenta();
  expect(venta).toMatchObject({ estado: 'P', metodo_pago: null, clave_cliente: cuerpo.clave });
  expect(await cuentasDeDinero(venta.id)).toEqual([]);
});

test('cliente ya suscrito → sí avisar: el aviso sale a su chat con lo mínimo y el comprobante dice que va en camino, sin ofrecer el QR', async ({ page }) => {
  // Preparar: un cliente con celular que ya se suscribió al bot (como si hubiera compartido su número en Telegram)
  const nombre = 'Cliente ya suscrito a los avisos';
  const chat = '700000001';   // ficticio: Telegram está simulado en el servidor E2E
  await B.consulta(
    "INSERT INTO clientes (nombre, tipo, telefono) SELECT $1::text, 'natural', '9911-2233' WHERE NOT EXISTS (SELECT 1 FROM clientes WHERE nombre = $1::text)",
    [nombre]
  );
  await B.consulta('INSERT INTO telegram_suscriptores (telefono, chat_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [normalizarTelefono('9911-2233'), chat]);
  const negocio = await B.valor('SELECT nombre FROM configuracion_negocio LIMIT 1');
  await A.entrar(page);
  await page.goto('/pos');
  await A.agregar(page, 'Medias de prueba');
  await A.elegirCliente(page, nombre);

  // Actuar
  const cuerpo = await A.cobrar(page, { metodo: 'Efectivo', aviso: true });

  // Comprobar: el comprobante, igual que antes del asistente (solo cambia que se ve en el modal)
  expect(cuerpo).toMatchObject({ pendiente: false, metodo_pago: 'efectivo', notificar_telegram: true });
  const comprobante = A.comprobante(page);
  await expect(comprobante).toBeVisible();
  await expect(comprobante.locator('[data-exito-telegram]')).toHaveText('El aviso por Telegram va en camino al cliente.');
  await expect(comprobante.getByRole('link', { name: 'Mostrar el QR para suscribirse' })).toBeHidden();
  const venta = await ultimaVenta();
  expect(venta).toMatchObject({ estado: 'C', metodo_pago: 'efectivo', clave_cliente: cuerpo.clave });

  // Comprobar: le llegó UN aviso a su chat, con el negocio, el comprobante y el total (sale después de responder)
  const numero = await B.valor('SELECT numero_factura FROM ventas WHERE id = $1', [venta.id]);
  const alCliente = () => Telegram.enviados().filter((m) => m.metodo === 'sendMessage' && m.chat_id === chat);
  await expect.poll(() => alCliente().length).toBe(1);
  const [aviso] = alCliente();
  expect(aviso.text).toContain(`${negocio}: registramos tu compra.`);
  expect(aviso.text).toContain(`Comprobante: ${numero}`);
  expect(aviso.text).toContain('Total: ');
  expect(aviso.text).not.toContain('Medias de prueba');   // sin los productos
});

test('con el teclado: diálogo con nombre, las flechas eligen sin avanzar, el foco no sale del modal y Escape devuelve el foco a Cobrar', async ({ page }) => {
  // Preparar: a Consumidor Final (dos pasos)
  const ventasAntes = await contarVentas();
  await A.entrar(page);
  await page.goto('/pos');
  await A.agregar(page, 'Medias de prueba');
  const cobrarCarrito = A.carrito(page).getByRole('button', { name: /^Cobrar L/ });

  // Actuar y comprobar: Enter en «Cobrar» abre el diálogo, con el foco en la opción marcada
  await cobrarCarrito.focus();
  await page.keyboard.press('Enter');
  const m = A.asistente(page);
  await expect(m).toBeVisible();
  await expect(m).toHaveAttribute('aria-modal', 'true');
  await expect(progreso(page)).toHaveText('Paso 1 de 2');
  const contado = m.getByRole('radio', { name: 'Contado', exact: true });
  const credito = m.getByRole('radio', { name: 'Crédito', exact: true });
  await expect(contado).toBeFocused();

  // Las flechas mueven el foco y eligen, sin cambiar de paso
  await page.keyboard.press('ArrowDown');
  await expect(credito).toBeFocused();
  await expect(credito).toHaveAttribute('aria-checked', 'true');
  await expect(progreso(page)).toHaveText('Paso 1 de 2');
  await page.keyboard.press('ArrowUp');
  await expect(contado).toHaveAttribute('aria-checked', 'true');

  // Enter confirma y pasa al método; sin cliente no hay paso de Telegram y se explica por qué
  await page.keyboard.press('Enter');
  await expect(progreso(page)).toHaveText('Paso 2 de 2');
  await expect(m.getByRole('radio', { name: 'Efectivo' })).toBeFocused();
  await expect(m.locator('[data-nota-telegram]')).toBeVisible();

  // Tab y Mayús+Tab dan la vuelta sin salir del modal
  const focoEnElModal = () => page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[role="dialog"]')));
  for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); expect(await focoEnElModal()).toBe(true); }
  for (let i = 0; i < 8; i++) { await page.keyboard.press('Shift+Tab'); expect(await focoEnElModal()).toBe(true); }

  // «Atrás» vuelve al paso 1; Escape cierra, el foco vuelve a «Cobrar» y no se registró nada
  await m.getByRole('button', { name: 'Atrás' }).click();
  await expect(progreso(page)).toHaveText('Paso 1 de 2');
  await page.keyboard.press('Escape');
  await expect(m).toBeHidden();
  await expect(cobrarCarrito).toBeFocused();
  expect(await contarVentas()).toBe(ventasAntes);
});

test('abrir, cerrar o recorrer el asistente no crea ni cambia la clave del cobro; el reintento usa la misma', async ({ page }) => {
  // Preparar
  const llave = 'pos:carrito:' + await B.idUsuario('admin');
  const claveGuardada = () => page.evaluate((k) => (JSON.parse(window.localStorage.getItem(k)) || {}).clave, llave);
  await A.entrar(page);
  await page.goto('/pos');
  await A.agregar(page, 'Camiseta de prueba');

  // Abrir y cerrar antes de cobrar: todavía no hay clave (se crea en el primer intento de cobro)
  await A.abrirCobro(page);
  await page.keyboard.press('Escape');
  await expect(A.asistente(page)).toBeHidden();
  expect(await claveGuardada()).toBeNull();

  // Primer intento sin conexión: ahí nace la clave
  await page.route('**/pos/cobrar', (route) => route.abort('internetdisconnected'));
  const primero = await A.cobrar(page, { metodo: 'Efectivo' });
  await expect(A.asistente(page).getByRole('alert')).toBeVisible();
  expect(await claveGuardada()).toBe(primero.clave);

  // Cerrar, volver a abrir, avanzar y retroceder: la clave sigue siendo la misma
  await A.asistente(page).getByRole('button', { name: 'Cerrar' }).click();
  await A.abrirCobro(page);
  await A.asistente(page).getByRole('radio', { name: 'Contado', exact: true }).click();
  await A.asistente(page).getByRole('button', { name: 'Atrás' }).click();
  expect(await claveGuardada()).toBe(primero.clave);

  // Con la red de vuelta, el cobro sale con esa clave y se registra una sola vez
  await page.unroute('**/pos/cobrar');
  await A.completarCobro(page, { metodo: 'Efectivo' });
  const segundo = await A.cobrar(page);
  expect(segundo.clave).toBe(primero.clave);
  await expect(A.comprobante(page)).toBeVisible();
  expect(Number(await B.valor('SELECT COUNT(*) FROM ventas WHERE clave_cliente = $1', [primero.clave]))).toBe(1);
});

test.describe('en el celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('el asistente ocupa la pantalla y, al empezar la venta siguiente, el panel del carrito queda cerrado', async ({ page }) => {
    // Preparar
    await A.entrar(page);
    await page.goto('/pos');
    await A.agregar(page, 'Gorra de prueba');

    // Actuar: la barra flotante abre el carrito, y su «Cobrar», el asistente
    await page.getByRole('button', { name: /^Ver carrito/ }).click();
    await A.abrirCobro(page);

    // Comprobar: el panel del asistente cubre el ancho y el alto de la pantalla
    const caja = await A.asistente(page).locator('.cobro-panel').boundingBox();
    expect(Math.round(caja.width)).toBe(390);
    expect(Math.round(caja.height)).toBe(844);

    // Actuar: cobrar y empezar la venta siguiente
    await A.completarCobro(page, { metodo: 'Efectivo' });
    await A.cobrar(page);
    await expect(A.comprobante(page)).toBeVisible();
    await A.comprobante(page).getByRole('button', { name: 'Nueva venta' }).click();

    // Comprobar: el modal y el panel del carrito se cerraron; se ve la barra flotante
    await expect(A.comprobante(page)).toBeHidden();
    await expect(page.getByRole('button', { name: /^Ver carrito/ })).toBeVisible();
  });
});
