import { StaffKind, StaffStatus } from '@prisma/client';
import { WorkShiftStaff } from '../interfaces/work-shift-staff.interface.js';
import { HoursOverride } from '../../location/hours/interfaces/hours-override.interface.js';
import { LocationHours } from '../../location/hours/interfaces/location-hours.interface.js';
import { locationHoursOn, overrideOn, resolveWorkShifts } from './work-shifts.rules.js';

const person: WorkShiftStaff = { id: 'anna', kind: StaffKind.PERSON, status: StaffStatus.ACTIVE };
const table: WorkShiftStaff = { id: 'table', kind: StaffKind.RESOURCE, status: StaffStatus.ACTIVE };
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
// 2026-12-28 is a Monday.
const week: LocationHours = { week: everyDay(720, 1440), overrides: [] };
const resolve = (
  hours: LocationHours,
  from: string,
  to = from,
  shifts: { staffId: string; date: string; startMinute: number; endMinute: number }[] = [],
  staff = [person, table],
) => resolveWorkShifts({ shifts, hours, staff, from, to });

describe('resolveWorkShifts', () => {
  it('gives a person only their own shift and a resource the location hours', () => {
    expect(
      resolve(week, '2026-12-28', '2026-12-28', [
        { staffId: 'anna', date: '2026-12-28', startMinute: 540, endMinute: 1080 },
      ]),
    ).toEqual([
      { staffId: 'anna', date: '2026-12-28', startMinute: 540, endMinute: 1080 },
      { staffId: 'table', date: '2026-12-28', startMinute: 720, endMinute: 1440 },
    ]);
    // No shift: the person does not work even while the location is open.
    expect(resolve(week, '2026-12-28')).toEqual([
      { staffId: 'table', date: '2026-12-28', startMinute: 720, endMinute: 1440 },
    ]);
  });

  it('prefers the own shift of a resource to the location hours', () => {
    expect(
      resolve(week, '2026-12-28', '2026-12-28', [
        { staffId: 'table', date: '2026-12-28', startMinute: 600, endMinute: 1380 },
      ]),
    ).toEqual([{ staffId: 'table', date: '2026-12-28', startMinute: 600, endMinute: 1380 }]);
  });

  it('leaves a resource without hours on a weekday missing from the week, people keep their shifts', () => {
    const hours = { week: [day(2, 720, 1440)], overrides: [] };
    expect(
      resolve(hours, '2026-12-28', '2026-12-28', [
        { staffId: 'anna', date: '2026-12-28', startMinute: 540, endMinute: 1080 },
      ]),
    ).toEqual([{ staffId: 'anna', date: '2026-12-28', startMinute: 540, endMinute: 1080 }]);
  });

  it('closes the location for everyone over a closed range, own shifts included', () => {
    const hours = {
      ...week,
      overrides: [override({ dateFrom: '2026-12-31', dateTo: '2027-01-01' })],
    };
    const shifts = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map((date) => ({
      staffId: 'anna',
      date,
      startMinute: 540,
      endMinute: 1080,
    }));
    const result = resolve(hours, '2026-12-30', '2027-01-02', shifts);
    expect([...new Set(result.map((shift) => shift.date))]).toEqual([
      '2026-12-30',
      '2027-01-02',
    ]);
  });

  it('takes special hours with open days instead of the week', () => {
    const hours = {
      ...week,
      overrides: [override({ days: everyDay(600, 1080) })],
    };
    expect(resolve(hours, '2026-12-31', '2026-12-31', [], [table])).toEqual([
      { staffId: 'table', date: '2026-12-31', startMinute: 600, endMinute: 1080 },
    ]);
  });

  it('gives no hours to an archived resource', () => {
    expect(
      resolve(week, '2026-12-28', '2026-12-28', [], [
        { ...table, status: StaffStatus.INACTIVE },
      ]),
    ).toEqual([]);
  });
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
    expect(locationHoursOn({ week: [], overrides: [newHours, holiday] }, '2027-02-23')).toEqual({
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
    expect(locationHoursOn({ week: [day(2, 600, 1200)], overrides: [] }, '2026-12-28')).toEqual({
      day: null,
      closed: false,
    });
  });
});
