import { dueDay } from './bonus-daily.rules.js';

describe('dueDay', () => {
  it('is today from the hour on in the zone, yesterday before it', () => {
    // 08:59 and 09:00 UTC are 11:59 and 12:00 in Minsk.
    expect(dueDay(new Date('2026-12-13T08:59:00Z'), 'Europe/Minsk', 12)).toBe('2026-12-12');
    expect(dueDay(new Date('2026-12-13T09:00:00Z'), 'Europe/Minsk', 12)).toBe('2026-12-13');
    expect(dueDay(new Date('2026-12-12T22:30:00Z'), 'Europe/Minsk', 3)).toBe('2026-12-12');
  });
});
