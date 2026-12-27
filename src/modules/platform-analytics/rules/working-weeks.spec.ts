import { weekStarts, workingWeeks } from './working-weeks.js';

describe('weekStarts', () => {
  it('gives Mondays, the present week last, and one more before them', () => {
    // A Sunday belongs to the week that ends with it.
    expect(weekStarts('2026-12-27', 2)).toEqual([
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
    ]);
    expect(weekStarts('2026-12-28', 2).at(-1)).toBe('2026-12-28');
  });
});

describe('workingWeeks', () => {
  it('explains each week by the one before it', () => {
    expect(
      workingWeeks(
        ['2026-12-07', '2026-12-14', '2026-12-21'],
        [
          ['a', 'b'],
          ['b', 'c'],
          ['b', 'c', 'a'],
        ],
      ),
    ).toEqual([
      {
        weekStart: '2026-12-14',
        working: ['b', 'c'],
        started: ['c'],
        stopped: ['a'],
      },
      {
        weekStart: '2026-12-21',
        working: ['b', 'c', 'a'],
        started: ['a'],
        stopped: [],
      },
    ]);
  });
});
