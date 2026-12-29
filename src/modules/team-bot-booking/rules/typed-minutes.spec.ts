import { typedMinutes } from './typed-minutes.js';

describe('typedMinutes', () => {
  it.each([
    ['90', 90],
    ['90 мин', 90],
    ['2 часа', 120],
    ['1,5 ч', 90],
    ['1 ч 30 мин', 90],
    ['15:00', null],
    ['Час', null],
    ['завтра', null],
  ])('«%s» is %s', (text, minutes) => {
    expect(typedMinutes(text)).toBe(minutes);
  });
});
