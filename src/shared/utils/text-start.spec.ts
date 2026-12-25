import { textStart } from './text-start.js';

describe('textStart', () => {
  it.each([
    ['абв', 2, 'аб'],
    ['абв', 5, 'абв'],
    ['абв', -1, ''],
    ['а😀б', 2, 'а'],
    ['а😀б', 3, 'а😀'],
  ])('%s, %i characters', (text, limit, start) => {
    expect(textStart(text, limit)).toBe(start);
  });
});
