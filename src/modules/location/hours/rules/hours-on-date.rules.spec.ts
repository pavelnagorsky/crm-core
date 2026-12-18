import { HoursOverride } from '../interfaces/hours-override.interface.js';
import { LocationHours } from '../interfaces/location-hours.interface.js';
import { hasHoursFrom, hoursByDate, locationHoursOn, overrideOn } from './hours-on-date.rules.js';

const day = (weekday: number, openMinute: number, closeMinute: number) => ({
  weekday,
  openMinute,
  closeMinute,
});
const everyDay = (openMinute: number, closeMinute: number) =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => day(weekday, openMinute, closeMinute));
const override = (partial: Partial<HoursOverride>): HoursOverride => ({
  id: partial.id ?? 'o',
  dateFrom: '2026-12-31',
  dateTo: '2026-12-31',
  label: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  days: [],
  ...partial,
});
const hours = (week: LocationHours['week'], overrides: HoursOverride[] = []): LocationHours => ({
  week,
  overrides,
});

describe('special hours in force on a date', () => {
  const newHours = override({
    id: 'winter',
    dateFrom: '2027-01-12',
    dateTo: null,
    days: everyDay(600, 1200),
  });
  const holiday = override({ id: 'holiday', dateFrom: '2027-02-23', dateTo: '2027-02-23' });

  it('starts open-ended hours on their date, not before', () => {
    expect(overrideOn([newHours], '2027-01-11')).toBeNull();
    expect(overrideOn([newHours], '2027-01-12')?.id).toBe('winter');
    expect(overrideOn([newHours], '2027-06-01')?.id).toBe('winter');
  });

  it('lets a later holiday inside open-ended hours win', () => {
    expect(overrideOn([newHours, holiday], '2027-02-23')?.id).toBe('holiday');
    expect(locationHoursOn(hours([], [newHours, holiday]), '2027-02-23')).toEqual({
      date: '2027-02-23',
      day: null,
      closed: true,
    });
  });

  it('prefers a bounded one on the same start, then the newer one', () => {
    const openEnded = override({ id: 'open', dateFrom: '2027-03-01', dateTo: null, createdAt: '2027-01-02T00:00:00.000Z' });
    const bounded = override({ id: 'bounded', dateFrom: '2027-03-01', dateTo: '2027-03-05', createdAt: '2027-01-01T00:00:00.000Z' });
    expect(overrideOn([openEnded, bounded], '2027-03-02')?.id).toBe('bounded');
    const newer = override({ id: 'newer', dateFrom: '2027-03-01', dateTo: '2027-03-03', createdAt: '2027-01-03T00:00:00.000Z' });
    expect(overrideOn([bounded, newer], '2027-03-02')?.id).toBe('newer');
  });

  it('is not closed by a weekday missing from the usual week', () => {
    // 2026-12-28 is a Monday.
    expect(locationHoursOn(hours([day(2, 600, 1200)]), '2026-12-28')).toEqual({
      date: '2026-12-28',
      day: null,
      closed: false,
    });
  });

  it('lists every date of a range', () => {
    const result = hoursByDate(
      hours(everyDay(720, 1440), [override({ dateFrom: '2026-12-31', dateTo: '2027-01-01' })]),
      '2026-12-30',
      '2027-01-02',
    );
    expect(result.map(({ date, closed }) => [date, closed])).toEqual([
      ['2026-12-30', false],
      ['2026-12-31', true],
      ['2027-01-01', true],
      ['2027-01-02', false],
    ]);
  });
});

describe('hours from today on', () => {
  const today = '2026-12-28';

  it('has hours with a usual week, none without', () => {
    expect(hasHoursFrom(hours([day(3, 600, 1200)]), today)).toBe(true);
    expect(hasHoursFrom(hours([]), today)).toBe(false);
  });

  it('counts special hours that start after the booking window', () => {
    const summer = override({ dateFrom: '2027-06-01', dateTo: '2027-08-31', days: [day(6, 600, 1200)] });
    expect(hasHoursFrom(hours([], [summer]), today)).toBe(true);
  });

  it('ignores special hours that have ended', () => {
    const past = override({ dateFrom: '2026-12-01', dateTo: '2026-12-27', days: everyDay(600, 1200) });
    expect(hasHoursFrom(hours([], [past]), today)).toBe(false);
  });

  it('has none when open-ended closed hours cover every day from today', () => {
    const closedForGood = override({ dateFrom: '2026-12-20', dateTo: null });
    expect(hasHoursFrom(hours(everyDay(600, 1200), [closedForGood]), today)).toBe(false);
  });

  it('finds the usual week before closed hours that start later', () => {
    const closedLater = override({ dateFrom: '2027-01-10', dateTo: null });
    // Only Sundays work; the next one, 2027-01-03, comes before the closure.
    expect(hasHoursFrom(hours([day(7, 600, 1200)], [closedLater]), today)).toBe(true);
    expect(hasHoursFrom(hours([day(7, 600, 1200)], [closedLater]), '2027-01-04')).toBe(false);
  });

  it('finds the usual week again after bounded closed hours', () => {
    const holidays = override({ dateFrom: '2026-12-20', dateTo: '2027-01-15' });
    expect(hasHoursFrom(hours([day(1, 600, 1200)], [holidays]), today)).toBe(true);
  });
});
