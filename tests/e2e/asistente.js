// Ayudantes de las pruebas E2E para el asistente de cobro del punto de venta (Semana 10, views/pos/index.ejs).
// No es una prueba (playwright.config.js solo corre *.spec.js). Los selectores son por rol y por nombre, lo que ve
// y oye la persona: el carrito es la región «Venta actual» y el asistente, el diálogo «Cobrar la venta», que pasa a
// llamarse «Venta registrada» cuando muestra el comprobante.
const { expect } = require('@playwright/test');

const carrito = (page) => page.getByRole('complementary', { name: 'Venta actual' });
const asistente = (page) => page.getByRole('dialog', { name: 'Cobrar la venta' });
const comprobante = (page) => page.getByRole('dialog', { name: 'Venta registrada' });
const botonCobrarFinal = (page) => asistente(page).getByRole('button', { name: /^Cobrar L/ });

async function entrar(page, usuario = 'admin') {
  await page.goto('/login');
  await page.getByLabel('Usuario').fill(usuario);
  await page.getByLabel('Contraseña', { exact: true }).fill('Pruebas.2026');
  await page.getByRole('button', { name: 'Acceder' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

const agregar = (page, producto) => page.getByRole('button', { name: new RegExp(`^Agregar ${producto}`) }).click();

async function elegirCliente(page, nombre) {
  await carrito(page).getByRole('combobox', { name: 'Cliente' }).fill(nombre);
  await page.getByRole('option', { name: new RegExp(nombre) }).click();
}

// «Cobrar» del carrito: abre el asistente en el primer paso
async function abrirCobro(page) {
  await carrito(page).getByRole('button', { name: /^Cobrar L/ }).click();
  await expect(asistente(page)).toBeVisible();
}

// Recorre el asistente hasta el último paso, sin cobrar:
//   credito: false = Contado (paso 2: el método) | true = Crédito (paso 2: el vencimiento, opcional)
//   metodo:  'Efectivo', 'Tarjeta'... (si no se da, queda el que ya estaba marcado)
//   plazo:   '15 días', '30 días' o '60 días' (si no se da, sin fecha)
//   aviso:   true / false si la venta tiene cliente (aparece el paso de Telegram); null si es a Consumidor Final
async function completarCobro(page, { credito = false, metodo = null, plazo = null, aviso = null } = {}) {
  const m = asistente(page);
  const conAviso = aviso !== null;
  // Tocar Contado o Crédito la elige y pasa al paso 2
  await m.getByRole('radio', { name: credito ? 'Crédito' : 'Contado', exact: true }).click();
  if (!credito) {
    // Tocar un método lo elige y, si todavía hay otro paso (Telegram), avanza solo
    if (metodo) await m.getByRole('radio', { name: metodo, exact: true }).click();
    else if (conAviso) await m.getByRole('button', { name: 'Continuar' }).click();
  } else {
    if (plazo) await m.getByRole('button', { name: plazo, exact: true }).click();
    if (conAviso) await m.getByRole('button', { name: 'Continuar' }).click();
  }
  if (conAviso) await m.getByRole('radio', { name: aviso ? 'Sí, enviarle el aviso' : 'No, solo registrar la venta' }).click();
}

// Cobra desde el último paso (abre y recorre el asistente si hace falta) y devuelve el cuerpo enviado al servidor
async function cobrar(page, opciones) {
  if (!(await asistente(page).isVisible())) {
    await abrirCobro(page);
    await completarCobro(page, opciones);
  }
  const [peticion] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith('/pos/cobrar') && r.method() === 'POST'),
    botonCobrarFinal(page).click(),
  ]);
  return peticion.postDataJSON();
}

module.exports = { carrito, asistente, comprobante, botonCobrarFinal, entrar, agregar, elegirCliente, abrirCobro, completarCobro, cobrar };
