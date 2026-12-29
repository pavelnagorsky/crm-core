import { withNote } from './with-note.rules.js';

it('adds a line and keeps what was there', () => {
  expect(withNote(null, ' Любит кофе ')).toBe('Любит кофе');
  expect(withNote('Аллергия\n', 'Любит кофе')).toBe('Аллергия\nЛюбит кофе');
});

it('a repeat of the last line changes nothing', () => {
  expect(withNote('Аллергия\nЛюбит кофе', 'Любит кофе ')).toBe(
    'Аллергия\nЛюбит кофе',
  );
});

it('is not longer than a note may be', () => {
  expect(withNote('а'.repeat(990), 'б'.repeat(9))).toHaveLength(1000);
  expect(withNote('а'.repeat(990), 'б'.repeat(10))).toBeNull();
});
