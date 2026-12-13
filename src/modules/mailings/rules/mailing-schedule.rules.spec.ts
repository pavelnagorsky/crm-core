import { scheduleValid } from './mailing-schedule.rules.js';

const NOW = new Date('2026-12-13T07:00:00Z'); // 10:00 in Minsk
const TZ = 'Europe/Minsk';

describe('scheduleValid', () => {
  it('takes a time from 10 minutes ahead', () => {
    expect(scheduleValid(new Date('2026-12-13T07:10:00Z'), NOW, TZ)).toBe(true);
    expect(scheduleValid(new Date('2026-12-13T07:09:59Z'), NOW, TZ)).toBe(false);
  });

  it('takes a time up to 30 days ahead', () => {
    expect(scheduleValid(new Date('2027-01-12T07:00:00Z'), NOW, TZ)).toBe(true);
    expect(scheduleValid(new Date('2027-01-12T07:00:01Z'), NOW, TZ)).toBe(false);
  });

  it('takes 9:00 to 21:00 by the location clock', () => {
    expect(scheduleValid(new Date('2026-12-14T06:00:00Z'), NOW, TZ)).toBe(true);
    expect(scheduleValid(new Date('2026-12-14T05:59:00Z'), NOW, TZ)).toBe(false);
    expect(scheduleValid(new Date('2026-12-14T18:00:00Z'), NOW, TZ)).toBe(true);
    expect(scheduleValid(new Date('2026-12-14T18:01:00Z'), NOW, TZ)).toBe(false);
  });

  it('reads the hours in the given zone', () => {
    // 20:30 in Minsk is 01:30 the next day in Vladivostok.
    const at = new Date('2026-12-14T17:30:00Z');
    expect(scheduleValid(at, NOW, TZ)).toBe(true);
    expect(scheduleValid(at, NOW, 'Asia/Vladivostok')).toBe(false);
  });
});
