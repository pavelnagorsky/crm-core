import {
  averageIntervalDays,
  noShowPercent,
} from './client-visit-stats.rules.js';

describe('noShowPercent', () => {
  it('is null when nothing was due', () => {
    expect(noShowPercent(0, 0)).toBeNull();
  });

  it('is zero without no-shows and 100 with only no-shows', () => {
    expect(noShowPercent(4, 0)).toBe(0);
    expect(noShowPercent(0, 3)).toBe(100);
  });

  it('rounds to a whole percent', () => {
    expect(noShowPercent(2, 1)).toBe(33);
    expect(noShowPercent(1, 2)).toBe(67);
    expect(noShowPercent(7, 1)).toBe(13);
  });
});

describe('averageIntervalDays', () => {
  const at = (iso: string) => new Date(iso);

  it('is null before two visits', () => {
    expect(
      averageIntervalDays(
        at('2026-01-01T10:00:00Z'),
        at('2026-01-01T10:00:00Z'),
        1,
        'UTC',
      ),
    ).toBeNull();
    expect(averageIntervalDays(null, null, 0, 'UTC')).toBeNull();
  });

  it('is null when both visits fall on one day of the zone', () => {
    expect(
      averageIntervalDays(
        at('2026-01-01T08:00:00Z'),
        at('2026-01-01T17:00:00Z'),
        2,
        'UTC',
      ),
    ).toBeNull();
  });

  it('divides the days between the first and the last by the gaps', () => {
    expect(
      averageIntervalDays(
        at('2026-01-01T10:00:00Z'),
        at('2026-01-31T10:00:00Z'),
        4,
        'UTC',
      ),
    ).toBe(10);
    expect(
      averageIntervalDays(
        at('2026-01-01T10:00:00Z'),
        at('2026-01-11T10:00:00Z'),
        4,
        'UTC',
      ),
    ).toBe(3);
  });

  it('counts calendar days of the zone, not 24-hour spans', () => {
    // 22:30 UTC on Jan 1 is already Jan 2 in Minsk (UTC+3): one day to the visit at noon on Jan 3.
    expect(
      averageIntervalDays(
        at('2026-01-01T22:30:00Z'),
        at('2026-01-03T09:00:00Z'),
        2,
        'Europe/Minsk',
      ),
    ).toBe(1);
    expect(
      averageIntervalDays(
        at('2026-01-01T22:30:00Z'),
        at('2026-01-03T09:00:00Z'),
        2,
        'UTC',
      ),
    ).toBe(2);
  });
});
