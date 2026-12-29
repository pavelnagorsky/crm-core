import { asksMore, shownBefore, withoutShown } from './asks-more.js';

it.each([
  ['Ещё', true],
  ['а еще?', true],
  ['покажи ещё 5', true],
  ['Показать остальных', true],
  ['а остальные?', true],
  ['Дальше', true],
  ['следующие', true],
  ['Ещё клиентов', true],
  ['ещё раз', false],
  ['ещё завтра', false],
  ['ещё подробнее', false],
  ['Следующий клиент?', false],
  ['следующая неделя', false],
  ['остальные мастера', false],
  ['что дальше?', false],
  ['ещё запиши Анну на 14:00', false],
  ['Кто завтра?', false],
])('%s asks for more: %s', (text, more) => {
  expect(asksMore(text)).toBe(more);
});

const said = (text: string, ...ids: string[]) => ({
  text,
  records: ids.map((id) => ({ kind: 'client', id, label: id })),
});

describe('shownBefore', () => {
  it('goes back to the question that began the list', () => {
    const history = [
      said('Кто завтра?', 'old'),
      said('Кто давно не был?', 'a', 'b'),
      said('ещё', 'c'),
    ];
    expect([...shownBefore(history)].sort()).toEqual(['a', 'b', 'c']);
  });

  it('erased answers have shown nothing', () => {
    expect(shownBefore([{ text: null, records: null }]).size).toBe(0);
  });
});

describe('withoutShown', () => {
  const text = 'Клиентов: 3.\nАнна [client_id=a]\nОльга [client_id=b]';

  it('takes away what was shown and says so', () => {
    const left = withoutShown(text, new Set(['a']));
    expect(left).not.toContain('Анна');
    expect(left).toContain('Ольга');
    expect(left).toContain('уже видел: 1');
  });

  it('keeps another booking of a client who was shown', () => {
    const booking = '15:00 Анна [booking_id=x version=1 client_id=a]';
    expect(withoutShown(booking, new Set(['a']))).toBe(booking);
    expect(withoutShown(booking, new Set(['x']))).not.toContain('Анна');
  });

  it('leaves the rest as it is', () => {
    expect(withoutShown(text, new Set())).toBe(text);
    expect(withoutShown(text, new Set(['z']))).toBe(text);
  });
});
