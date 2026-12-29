import { asksBack, saysNothing, withSaidBefore } from './asks-back.js';

it.each([
  ['К какому мастеру?', true],
  ['Свободно в 14:00 и 16:00. **Записать на 14:00?**', true],
  ['Могу показать остальных. Показать?\n', true],
  ['Завтра 3 записи.', false],
  ['На какой день записать? Можно завтра или в пятницу.', true],
  ['Есть телефон клиента? Если нет, запишу без него.', true],
  ['Напишите имя и телефон клиента.', true],
  ['Выберите день.', true],
  ['Готовый текст: «Анна, хотите записаться на завтра?»', false],
  ['Кого ждать?\n\nЗавтра Анна и Ольга.', false],
])('%s asks back: %s', (text, asks) => {
  expect(asksBack(text)).toBe(asks);
});

it.each([
  ['Что дальше?', true],
  ['Что делаем дальше?', true],
  ['**Что дальше?**', true],
  ['Завтра у Анны 3 записи, что дальше?', false],
  ['С чего начнём?', false],
  ['На какое время записать Анну?', false],
  ['На какой день перенести дальше?', false],
  ['Завтра 3 записи. Что дальше?', false],
  ['- Анна\n- Ольга\nЧто дальше?', false],
])('%s says nothing: %s', (text, nothing) => {
  expect(saysNothing(text)).toBe(nothing);
});

describe('withSaidBefore', () => {
  it('keeps both', () => {
    expect(withSaidBefore(' Анна, Ольга. ', 'Что дальше?')).toBe(
      'Анна, Ольга.\n\nЧто дальше?',
    );
  });

  it.each([
    ['', 'Анна'],
    ['Анна', 'Анна, Ольга'],
  ])('does not repeat «%s»', (said, text) => {
    expect(withSaidBefore(said, text)).toBe(text);
  });

  it('takes the longer of two when one is a part of the other', () => {
    expect(withSaidBefore('Анна. Кого?', 'Кого?')).toBe('Анна. Кого?');
  });
});
