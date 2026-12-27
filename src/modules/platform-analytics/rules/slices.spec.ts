import { shareOf, slices } from './slices.js';

describe('shareOf', () => {
  it.each([
    [10, 19, null],
    [10, 20, 50],
    [1, 30, 3],
    [0, 0, null],
  ])('%i of %i', (part, base, share) => {
    expect(shareOf(part, base)).toBe(share);
  });
});

describe('slices', () => {
  const of = (counts: Record<string, number>, inOrder = false) =>
    slices(
      Object.entries(counts).map(([key, count]) => ({ key, count })),
      { inOrder },
    );

  it('puts the biggest first, the rest and the unknown last', () => {
    expect(of({ NO_DATA: 12, A: 3, OTHER: 9, B: 6 })).toEqual([
      { key: 'B', count: 6, share: 20 },
      { key: 'A', count: 3, share: 10 },
      { key: 'OTHER', count: 9, share: 30 },
      { key: 'NO_DATA', count: 12, share: 40 },
    ]);
  });

  it('keeps the given order and leaves empty values out', () => {
    expect(of({ ONE: 1, NONE: 0, MANY: 5 }, true)).toEqual([
      { key: 'ONE', count: 1, share: null },
      { key: 'MANY', count: 5, share: null },
    ]);
  });

  it.each([
    ['nothing', {}, true],
    ['one value', { A: 30 }, true],
    ['80% without data', { A: 6, NO_DATA: 24 }, true],
    ['79% without data', { A: 21, NO_DATA: 79 }, false],
  ])('%s', (_, counts, isEmpty) => {
    expect(of(counts) === null).toBe(isEmpty);
  });
});
