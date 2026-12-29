import { describe, expect, it } from 'vitest';
import { otherDays } from './other-days.js';

const days = (...numbers: number[]) =>
  numbers.map((day) => `2027-01-${String(day).padStart(2, '0')}`);

describe('otherDays', () => {
  it('gives the day before, the next three and one a week later', () => {
    const [, second, , , , , , , ninth] = days(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
    expect(otherDays(days(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), second)).toEqual({
      earlier: '2027-01-01',
      next: days(3, 4, 5),
      later: ninth,
    });
  });

  it('never names a day twice', () =>
    expect(otherDays(days(2, 12, 13), '2027-01-02')).toEqual({
      earlier: null,
      next: days(12, 13),
      later: null,
    }));
});
