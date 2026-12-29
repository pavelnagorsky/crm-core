import { ReportPeriod } from '../enums/report-period.enum.js';
import { comparedRange, reportRange } from './report-ranges.js';

const MINSK = 'Europe/Minsk';
/** Tuesday, 13:30 in Minsk. */
const NOW = new Date('2026-12-29T10:30:00Z');
const { TODAY, YESTERDAY, WEEK, MONTH } = ReportPeriod;

it.each([
  [TODAY, '2026-12-29', '2026-12-29', '2026-12-29'],
  [YESTERDAY, '2027-01-01', '2026-12-31', '2026-12-31'],
  [WEEK, '2026-12-29', '2026-12-28', '2026-12-29'],
  [WEEK, '2027-01-03', '2026-12-28', '2027-01-03'],
  [MONTH, '2026-12-29', '2026-12-01', '2026-12-29'],
])('reportRange %s on %s', (period, today, from, to) => {
  expect(reportRange(period, today)).toEqual({ from, to });
});

it.each([
  // The same weekday up to the same time.
  [TODAY, '2026-12-21T21:00:00.000Z', '2026-12-22T10:30:00.000Z'],
  // A whole day.
  [YESTERDAY, '2026-12-20T21:00:00.000Z', '2026-12-21T21:00:00.000Z'],
  [WEEK, '2026-12-20T21:00:00.000Z', '2026-12-22T10:30:00.000Z'],
  [MONTH, '2026-10-31T21:00:00.000Z', '2026-11-29T10:30:00.000Z'],
])('comparedRange %s', (period, from, to) => {
  const range = reportRange(period, '2026-12-29');
  const before = comparedRange(period, range, MINSK, NOW);
  expect([before.from.toISOString(), before.to.toISOString()]).toEqual([
    from,
    to,
  ]);
});

it('comparedRange: the 31st with the last day of a shorter month', () => {
  const now = new Date('2026-03-31T09:00:00Z');
  const range = reportRange(MONTH, '2026-03-31');
  const { from, to } = comparedRange(MONTH, range, MINSK, now);
  expect(from.toISOString()).toBe('2026-01-31T21:00:00.000Z');
  expect(to.toISOString()).toBe('2026-02-28T09:00:00.000Z');
});
