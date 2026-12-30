// Foco: EL REPORTE DE ISV (Fase B1) en un navegador real: la persona elige el mes, abre el PDF y baja los
// documentos en CSV desde Finanzas, Reportes.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const B = require('../soporte/base');
const A = require('./asistente');

test.afterAll(async () => { await B.cerrar(); });

test('elige el mes, abre el PDF y descarga los documentos', async ({ page }) => {
  await A.entrar(page);
  await page.goto('/finanzas/reportes');
  const tarjeta = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Reporte de ISV' }) });
  const actual = await B.valor("SELECT to_char(hoy_negocio(), 'YYYY-MM')");
  await tarjeta.getByLabel('Mes').selectOption(actual);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/reporte-isv.png`, fullPage: true });

  const pdf = await page.request.get(await tarjeta.getByRole('link', { name: 'Ver PDF' }).getAttribute('href'));
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect(pdf.headers()['content-disposition']).toContain(`isv-${actual}.pdf`);

  const descarga = page.waitForEvent('download');
  await tarjeta.getByRole('link', { name: 'Documentos en CSV' }).click();
  const archivo = await descarga;
  expect(archivo.suggestedFilename()).toBe(`isv-${actual}.csv`);
  expect(fs.readFileSync(await archivo.path(), 'utf8')).toContain('Fecha,Movimiento,Número');
});
