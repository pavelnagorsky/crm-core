import {
  deltaPct,
  ratioByBucket,
  seriesPoints,
  sharePct,
  sumByBucket,
} from './analytics-kpi.js';

const day = (n: number) => new Date(Date.UTC(2026, 10, n));

describe('analytics kpi rules', () => {
  it('has no delta without a previous value', () => {
    expect(deltaPct(50, 0)).toBeNull();
    expect(deltaPct(0, 0)).toBeNull();
  });

  it('rounds the delta to one decimal and keeps its sign', () => {
    expect(deltaPct(412, 356)).toBe(15.7);
    expect(deltaPct(50, 100)).toBe(-50);
  });

  it('shares to zero over an empty whole', () => {
    expect(sharePct(5, 0)).toBe(0);
    expect(sharePct(1, 3)).toBe(33.3);
  });

  it('closes each window at the next start and the last at the period end', () => {
    const points = seriesPoints([day(1), day(2), day(3)], day(4), [1, 2]);
    expect(points.map((p) => p.to)).toEqual([day(2), day(3), day(4)]);
    expect(points.map((p) => p.value)).toEqual([1, 2, 0]);
  });

  it('sums rows into buckets and drops rows outside the timeline', () => {
    const rows = [
      { bucket: day(1), n: 2 },
      { bucket: day(1), n: 3 },
      { bucket: day(3), n: 7 },
      { bucket: day(9), n: 100 },
    ];
    expect(sumByBucket([day(1), day(2), day(3)], rows, (r) => r.n)).toEqual([
      5, 0, 7,
    ]);
  });

  it('divides per bucket and gives zero where the base is empty', () => {
    expect(ratioByBucket([1, 0, 2], [4, 0, 2])).toEqual([25, 0, 100]);
  });
});
