import { ToolPeriod } from '../enums/tool-period.enum.js';
import { periodText } from '../../../shared/time/date-text.js';
import { resolvePeriod } from './resolve-period.js';

// Tuesday 22 December 2026, 01:30 in Minsk (still Monday 21st in UTC).
const now = new Date('2026-12-21T22:30:00Z');
const tz = 'Europe/Minsk';

describe('resolvePeriod', () => {
  it.each([
    [ToolPeriod.TODAY, '2026-12-22', '2026-12-23', true],
    [ToolPeriod.YESTERDAY, '2026-12-21', '2026-12-22', false],
    [ToolPeriod.THIS_WEEK, '2026-12-21', '2026-12-23', true],
    [ToolPeriod.LAST_WEEK, '2026-12-14', '2026-12-21', false],
    [ToolPeriod.THIS_MONTH, '2026-12-01', '2026-12-23', true],
    [ToolPeriod.LAST_MONTH, '2026-11-01', '2026-12-01', false],
    [ToolPeriod.LAST_7_DAYS, '2026-12-16', '2026-12-23', true],
    [ToolPeriod.LAST_30_DAYS, '2026-11-23', '2026-12-23', true],
  ])(
    '%s in the location time zone',
    (period, from, toExclusive, unfinished) => {
      expect(resolvePeriod({ period }, tz, now)).toMatchObject({
        from,
        toExclusive,
        unfinished,
      });
    },
  );

  it('cuts future days off reports and keeps them for lists', () => {
    expect(
      resolvePeriod({ period: ToolPeriod.THIS_WEEK }, tz, now),
    ).toMatchObject({ toExclusive: '2026-12-23', cut: true });
    expect(
      resolvePeriod({ period: ToolPeriod.THIS_WEEK }, tz, now, true),
    ).toMatchObject({ toExclusive: '2026-12-28', cut: false });
  });

  it('takes custom days inclusive and refuses a wrong order', () => {
    expect(
      resolvePeriod(
        { period: ToolPeriod.CUSTOM, from: '2026-11-01', to: '2026-11-30' },
        tz,
        now,
      ),
    ).toMatchObject({ from: '2026-11-01', toExclusive: '2026-12-01' });
    expect(
      resolvePeriod(
        { period: ToolPeriod.CUSTOM, from: '2026-11-30', to: '2026-11-01' },
        tz,
        now,
      ),
    ).toBeNull();
    expect(resolvePeriod({ period: ToolPeriod.CUSTOM }, tz, now)).toBeNull();
  });

  it('names periods in words', () => {
    expect(periodText('2026-11-01', '2026-12-01', tz, now)).toBe('1-30 ноября');
    expect(periodText('2026-11-28', '2026-12-04', tz, now)).toBe(
      '28 ноября - 3 декабря',
    );
    expect(periodText('2025-11-03', '2025-11-04', tz, now)).toBe(
      '3 ноября 2025',
    );
  });
});
