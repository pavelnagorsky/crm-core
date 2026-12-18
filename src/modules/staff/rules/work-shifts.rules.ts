import { StaffKind, StaffStatus } from '@prisma/client';
import { LocationHoursDate } from '../../location/hours/interfaces/location-hours-date.interface.js';
import { ShiftRow } from '../interfaces/shift-row.interface.js';
import { WorkShiftStaff } from '../interfaces/work-shift-staff.interface.js';
import { WorkShift } from '../interfaces/work-shift.interface.js';

/**
 * The working time of each performer on each of `days` (docs/resources-rental-tech.md, 4.1). Only active performers
 * work: an archived one has no working time, whatever shifts it kept. A closed location: nobody. A person: their own
 * shift. A resource: its own shift, else the location hours. Sorted by date, then performer.
 */
export function resolveWorkShifts(input: {
  shifts: readonly ShiftRow[];
  days: readonly LocationHoursDate[];
  staff: readonly WorkShiftStaff[];
}): WorkShift[] {
  const own = new Map<string, ShiftRow>();
  for (const shift of input.shifts) own.set(`${shift.staffId}|${shift.date}`, shift);
  const staff = input.staff
    .filter((member) => member.status === StaffStatus.ACTIVE)
    .sort((a, b) => a.id.localeCompare(b.id));
  const result: WorkShift[] = [];
  for (const { date, day, closed } of input.days) {
    if (closed) continue;
    for (const member of staff) {
      const shift = own.get(`${member.id}|${date}`);
      if (shift)
        result.push({
          staffId: member.id,
          date,
          startMinute: shift.startMinute,
          endMinute: shift.endMinute,
        });
      else if (day && member.kind === StaffKind.RESOURCE)
        result.push({
          staffId: member.id,
          date,
          startMinute: day.openMinute,
          endMinute: day.closeMinute,
        });
    }
  }
  return result;
}
