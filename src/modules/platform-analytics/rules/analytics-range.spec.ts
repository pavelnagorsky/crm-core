import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { analyticsRange, monthsOf } from './analytics-range.js';

const START = new Date('2026-03-15T10:00:00Z');
const range = (period: AnalyticsPeriod, now: string) =>
  analyticsRange(period, new Date(now), START);

describe('analyticsRange', () => {
  it('counts whole days of Minsk, today included', () => {
    expect(range(AnalyticsPeriod.DAYS_30, '2026-12-27T09:00:00Z')).toEqual({
      period: AnalyticsPeriod.DAYS_30,
      firstDay: '2026-11-28',
      lastDay: '2026-12-27',
      from: new Date('2026-11-27T21:00:00Z'),
      to: new Date('2026-12-27T21:00:00Z'),
      previous: {
        firstDay: '2026-10-29',
        lastDay: '2026-11-27',
        from: new Date('2026-10-28T21:00:00Z'),
        to: new Date('2026-11-27T21:00:00Z'),
      },
    });
  });

  it('turns the day at midnight in Minsk, not in UTC', () => {
    const last = (now: string) => range(AnalyticsPeriod.DAYS_30, now).lastDay;
    expect(last('2026-12-27T20:59:59Z')).toBe('2026-12-27');
    expect(last('2026-12-27T21:00:00Z')).toBe('2026-12-28');
  });

  it('has 90 days and 90 before them', () => {
    expect(
      range(AnalyticsPeriod.DAYS_90, '2026-12-27T09:00:00Z'),
    ).toMatchObject({
      firstDay: '2026-09-29',
      previous: { firstDay: '2026-07-01', lastDay: '2026-09-28' },
    });
  });

  it('takes this month and 11 before it, against the same days a year earlier', () => {
    expect(
      range(AnalyticsPeriod.MONTHS_12, '2026-12-27T09:00:00Z'),
    ).toMatchObject({
      firstDay: '2026-01-01',
      lastDay: '2026-12-27',
      previous: { firstDay: '2025-01-01', lastDay: '2025-12-27' },
    });
    // The month turns with the day of Minsk; the 29th of February has the 28th before it.
    expect(
      range(AnalyticsPeriod.MONTHS_12, '2028-02-28T21:00:00Z'),
    ).toMatchObject({
      firstDay: '2027-03-01',
      lastDay: '2028-02-29',
      previous: { firstDay: '2026-03-01', lastDay: '2027-02-28' },
    });
  });

  it('compares all the time with nothing', () => {
    expect(range(AnalyticsPeriod.ALL, '2026-12-27T09:00:00Z')).toMatchObject({
      firstDay: '2026-03-15',
      lastDay: '2026-12-27',
      previous: null,
    });
  });
});

describe('monthsOf', () => {
  it('names every month of the range', () => {
    const months = (period: AnalyticsPeriod) =>
      monthsOf(range(period, '2026-12-27T09:00:00Z'));
    expect(months(AnalyticsPeriod.DAYS_30)).toEqual(['2026-11', '2026-12']);
    expect(months(AnalyticsPeriod.MONTHS_12)).toHaveLength(12);
    expect(months(AnalyticsPeriod.ALL)[0]).toBe('2026-03');
  });
});
