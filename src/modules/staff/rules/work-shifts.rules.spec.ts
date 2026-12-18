import { StaffKind, StaffStatus } from '@prisma/client';
import { LocationHoursDate } from '../../location/hours/interfaces/location-hours-date.interface.js';
import { ShiftRow } from '../interfaces/shift-row.interface.js';
import { WorkShiftStaff } from '../interfaces/work-shift-staff.interface.js';
import { resolveWorkShifts } from './work-shifts.rules.js';

const person: WorkShiftStaff = { id: 'anna', kind: StaffKind.PERSON, status: StaffStatus.ACTIVE };
const table: WorkShiftStaff = { id: 'table', kind: StaffKind.RESOURCE, status: StaffStatus.ACTIVE };
const open = (date: string, openMinute = 720, closeMinute = 1440): LocationHoursDate => ({
  date,
  day: { weekday: 1, openMinute, closeMinute },
  closed: false,
});
const noHours = (date: string): LocationHoursDate => ({ date, day: null, closed: false });
const closed = (date: string): LocationHoursDate => ({ date, day: null, closed: true });
const shift = (staffId: string, date: string, startMinute: number, endMinute: number): ShiftRow => ({
  staffId,
  date,
  startMinute,
  endMinute,
});
const resolve = (
  days: LocationHoursDate[],
  shifts: ShiftRow[] = [],
  staff = [person, table],
) => resolveWorkShifts({ shifts, days, staff });

describe('resolveWorkShifts', () => {
  it('gives a person only their own shift and a resource the location hours', () => {
    expect(resolve([open('2026-12-28')], [shift('anna', '2026-12-28', 540, 1080)])).toEqual([
      shift('anna', '2026-12-28', 540, 1080),
      shift('table', '2026-12-28', 720, 1440),
    ]);
    // No shift: the person does not work even while the location is open.
    expect(resolve([open('2026-12-28')])).toEqual([shift('table', '2026-12-28', 720, 1440)]);
  });

  it('prefers the own shift of a resource to the location hours', () => {
    expect(resolve([open('2026-12-28')], [shift('table', '2026-12-28', 600, 1380)])).toEqual([
      shift('table', '2026-12-28', 600, 1380),
    ]);
  });

  it('leaves a resource without hours on a day without them, people keep their shifts', () => {
    expect(resolve([noHours('2026-12-28')], [shift('anna', '2026-12-28', 540, 1080)])).toEqual([
      shift('anna', '2026-12-28', 540, 1080),
    ]);
  });

  it('closes the location for everyone on a closed day, own shifts included', () => {
    const dates = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
    const result = resolve(
      [open(dates[0]), closed(dates[1]), closed(dates[2]), open(dates[3])],
      dates.map((date) => shift('anna', date, 540, 1080)),
    );
    expect([...new Set(result.map((item) => item.date))]).toEqual(['2026-12-30', '2027-01-02']);
  });

  it('gives no working time to an archived performer, own shifts included', () => {
    expect(
      resolve(
        [open('2026-12-28')],
        [shift('anna', '2026-12-28', 540, 1080), shift('table', '2026-12-28', 600, 1380)],
        [
          { ...person, status: StaffStatus.INACTIVE },
          { ...table, status: StaffStatus.INACTIVE },
        ],
      ),
    ).toEqual([]);
  });
});
