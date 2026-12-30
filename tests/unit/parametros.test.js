// Parámetros (Fase A, ADR 007): cómo se traduce lo que escribe la persona al valor que guarda la base, y cómo
// se muestra. Cada prueba dice qué se rompe si falla.
const { valorDesdeFormulario, valorTexto } = require('../../controllers/parametros');

describe('valorDesdeFormulario', () => {
  // Si falla: quien escribe «15» guardaría 15 (1500 %) en vez de 0.15, o una coma decimal se rechazaría.
  test('los porcentajes se escriben como se leen y se guardan como fracción', () => {
    expect(valorDesdeFormulario('porcentaje', '15')).toBe(0.15);
    expect(valorDesdeFormulario('porcentaje', '15,5')).toBe(0.155);
    expect(valorDesdeFormulario('porcentaje', '0')).toBe(0);
  });
  // Si falla: llegaría a la base un texto donde va un número.
  test('rechaza lo que no es un número en los tipos numéricos', () => {
    expect(() => valorDesdeFormulario('monto', 'mil')).toThrow(/número/);
    expect(() => valorDesdeFormulario('dias', '')).toThrow(/Escribe el valor/);
  });
  // Si falla: un parámetro de sí o no guardaría el texto en vez del valor.
  test('sí o no se guarda como booleano', () => {
    expect(valorDesdeFormulario('booleano', 'Sí')).toBe(true);
    expect(valorDesdeFormulario('booleano', 'no')).toBe(false);
    expect(() => valorDesdeFormulario('booleano', 'tal vez')).toThrow(/sí o no/);
  });
  // Si falla: se podría mandar una tabla arbitraria desde el navegador antes de que exista su pantalla.
  test('las tablas todavía no se editan desde la pantalla', () => {
    expect(() => valorDesdeFormulario('tabla', '[]')).toThrow(/todavía no se edita/);
  });
});

describe('valorTexto', () => {
  // Si falla: el historial mostraría 0.15 en vez de 15 %, o redondearía una tasa como 12.5 %.
  test('muestra cada tipo como se lee', () => {
    expect(valorTexto('porcentaje', 0.15)).toBe('15 %');
    expect(valorTexto('porcentaje', 0.125)).toBe('12.5 %');
    expect(valorTexto('dias', 30)).toBe('30 días');
    expect(valorTexto('dias', 1)).toBe('1 día');
    expect(valorTexto('booleano', true)).toBe('Sí');
  });
});
