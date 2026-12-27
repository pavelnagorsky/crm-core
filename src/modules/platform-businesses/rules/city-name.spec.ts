import { cityName } from './city-name.js';

describe('cityName', () => {
  it.each([
    ['минск', 'Минск'],
    ['МИНСК', 'Минск'],
    ['  Минск ', 'Минск'],
    ['новая  боровая', 'Новая Боровая'],
    ['РОСТОВ-НА-ДОНУ', 'Ростов-на-Дону'],
    ['Ростов-на-Дону', 'Ростов-на-Дону'],
    ['Марьина Горка', 'Марьина Горка'],
    ['', null],
    ['  ', null],
    [null, null],
    [undefined, null],
  ])('%s', (typed, name) => {
    expect(cityName(typed)).toBe(name);
  });
});
