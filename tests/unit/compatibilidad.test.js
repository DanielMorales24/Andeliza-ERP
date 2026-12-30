// Contra qué código se prueba la compatibilidad (tests/compatibilidad/correr.js): el que está publicado.
// Se publica desde main, así que es la punta de main; o el main anterior si ya se está parado en main.
const { referencia } = require('../compatibilidad/correr');

// Un git de mentira: contesta solo lo que referencia() pregunta
const git = ({ head, main }) => (...args) => {
  const pedido = args.join(' ');
  if (pedido === 'rev-parse HEAD') return head;
  if (pedido === 'rev-parse --verify origin/main') {
    if (!main) throw new Error('no existe origin/main');
    return main;
  }
  throw new Error(`git ${pedido} no se esperaba`);
};

describe('Código publicado con el que se prueba la compatibilidad', () => {
  test('en una rama de trabajo es la punta de main', () => {
    expect(referencia(git({ head: 'aaa', main: 'bbb' }), {})).toBe('origin/main');
  });

  test('en main ya publicado es el main anterior', () => {
    expect(referencia(git({ head: 'bbb', main: 'bbb' }), {})).toBe('HEAD^1');
  });

  test('REF_COMPAT manda sobre todo lo demás', () => {
    expect(referencia(git({ head: 'aaa', main: 'bbb' }), { REF_COMPAT: 'semana-10' })).toBe('semana-10');
  });

  test('sin origin/main se detiene y dice qué falta, en vez de comparar contra otra cosa', () => {
    expect(() => referencia(git({ head: 'aaa', main: null }), {})).toThrow(/origin\/main.*REF_COMPAT/s);
  });
});
