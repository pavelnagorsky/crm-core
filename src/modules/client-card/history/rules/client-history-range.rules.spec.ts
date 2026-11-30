import {
  clientHistoryRange,
  clientHistoryTimezone,
} from './client-history-range.rules.js';

describe('clientHistoryRange', () => {
  it('turns inclusive days of the zone into half-open UTC bounds', () => {
    // Minsk is UTC+3 all year: the day starts at 21:00 UTC of the day before.
    expect(
      clientHistoryRange('2026-11-20', '2026-11-20', 'Europe/Minsk'),
    ).toEqual({
      from: new Date('2026-11-19T21:00:00.000Z'),
      to: new Date('2026-11-20T21:00:00.000Z'),
    });
  });

  it('leaves a missing side open', () => {
    expect(clientHistoryRange(undefined, '2026-11-20', 'UTC')).toEqual({
      from: undefined,
      to: new Date('2026-11-21T00:00:00.000Z'),
    });
    expect(clientHistoryRange(undefined, undefined, 'UTC')).toEqual({
      from: undefined,
      to: undefined,
    });
  });
});

describe('clientHistoryTimezone', () => {
  it('prefers the requested zone, then the first location, then UTC', () => {
    expect(clientHistoryTimezone('Asia/Tokyo', 'Europe/Minsk')).toBe(
      'Asia/Tokyo',
    );
    expect(clientHistoryTimezone(undefined, 'Europe/Minsk')).toBe(
      'Europe/Minsk',
    );
    expect(clientHistoryTimezone(undefined, undefined)).toBe('UTC');
  });
});
