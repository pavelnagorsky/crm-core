import { LeadTimeBucket } from '../../enums/lead-time-bucket.enum.js';
import { leadTimeTotals } from './lead-time.js';

describe('leadTimeTotals', () => {
  const totals = leadTimeTotals([
    { days: 0, count: 5, cancelled: 0, totalDays: 0 },
    { days: 1, count: 3, cancelled: 1, totalDays: 3 },
    { days: 2, count: 1, cancelled: 0, totalDays: 2 },
    { days: 8, count: 1, cancelled: 1, totalDays: 30 },
  ]);

  it('merges days into the four buckets in a fixed order', () => {
    expect(totals.buckets.map((b) => [b.bucket, b.count])).toEqual([
      [LeadTimeBucket.SAME_DAY, 5],
      [LeadTimeBucket.D1_2, 4],
      [LeadTimeBucket.D3_7, 0],
      [LeadTimeBucket.OVER_7, 1],
    ]);
  });

  it('counts shares and cancellations per bucket', () => {
    expect(totals.buckets[1].sharePct).toBe(40);
    expect(totals.buckets[1].cancelPct).toBe(25);
    expect(totals.buckets[3].cancelPct).toBe(100);
  });

  it('averages the real days, not the capped ones', () => {
    expect(totals.avgDays).toBe(3.5);
  });

  it('is zero without bookings', () => {
    expect(leadTimeTotals([]).avgDays).toBe(0);
  });
});
