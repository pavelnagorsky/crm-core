import { occupancyByBucket } from './occupancy-by-bucket.js';

const day = (n: number) => new Date(Date.UTC(2026, 10, n));
const window = (n: number, capacity: number, booked: number) => ({
  start: day(n),
  metrics: { capacityMinutes: capacity, bookedMinutes: booked, pct: 0, closed: false },
});

describe('occupancyByBucket', () => {
  it('collects the days of a week bucket by minutes, not by averaging percents', () => {
    const pct = occupancyByBucket(
      [day(1), day(8)],
      [window(1, 100, 100), window(2, 300, 0), window(8, 200, 50)],
    );
    expect(pct).toEqual([25, 25]);
  });

  it('is zero for a bucket without working time and skips days before the timeline', () => {
    expect(
      occupancyByBucket([day(5), day(6)], [window(1, 100, 50), window(6, 0, 0)]),
    ).toEqual([0, 0]);
  });
});
