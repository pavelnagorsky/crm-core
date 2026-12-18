import { StaffKind, StaffStatus } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { HoursDay } from '../../location/hours/interfaces/hours-day.interface.js';
import { HoursOverride } from '../../location/hours/interfaces/hours-override.interface.js';
import { LocationHours } from '../../location/hours/interfaces/location-hours.interface.js';
import { ShiftRow } from '../interfaces/shift-row.interface.js';
import { WorkShiftStaff } from '../interfaces/work-shift-staff.interface.js';
import { WorkShift } from '../interfaces/work-shift.interface.js';

/** ISO weekday of a calendar day «YYYY-MM-DD». */
export function weekdayOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return TimeUtils.isoWeekday(year, month, day);
}

/**
 * The special hours in force on `date` (docs/resources-rental-tech.md, 4.1): of those covering it, the latest
 * `dateFrom`; on a tie bounded ones before open-ended, then the newer one.
 */
export function overrideOn(
  overrides: readonly HoursOverride[],
  date: string,
): HoursOverride | null {
  let best: HoursOverride | null = null;
  for (const override of overrides) {
    if (override.dateFrom > date) continue;
    if (override.dateTo !== null && override.dateTo < date) continue;
    if (!best || wins(override, best)) best = override;
  }
  return best;
}

function wins(candidate: HoursOverride, current: HoursOverride): boolean {
  if (candidate.dateFrom !== current.dateFrom)
    return candidate.dateFrom > current.dateFrom;
  const candidateBounded = candidate.dateTo !== null;
  if (candidateBounded !== (current.dateTo !== null)) return candidateBounded;
  return candidate.createdAt > current.createdAt;
}

/**
 * The location hours on `date`: `day` null - no hours; `closed` - special hours close the location that day, for
 * everyone. A weekday missing from the usual week only means resources do not work.
 */
export function locationHoursOn(
  hours: LocationHours,
  date: string,
): { day: HoursDay | null; closed: boolean } {
  const weekday = weekdayOf(date);
  const override = overrideOn(hours.overrides, date);
  const days = override ? override.days : hours.week;
  const day = days.find((item) => item.weekday === weekday) ?? null;
  return { day, closed: override !== null && day === null };
}

/**
 * The working time of each performer on each date from `from` to `to` (docs/resources-rental-tech.md, 4.1). A closed
 * location: nobody. A person: their own shift. A resource: its own shift, else the location hours while it is active.
 * Sorted by date, then performer.
 */
export function resolveWorkShifts(input: {
  shifts: readonly ShiftRow[];
  hours: LocationHours;
  staff: readonly WorkShiftStaff[];
  from: string;
  to: string;
}): WorkShift[] {
  const own = new Map<string, ShiftRow>();
  for (const shift of input.shifts) own.set(`${shift.staffId}|${shift.date}`, shift);
  const staff = [...input.staff].sort((a, b) => a.id.localeCompare(b.id));
  const result: WorkShift[] = [];
  for (const date of TimeUtils.enumerateDates(input.from, input.to)) {
    const { day, closed } = locationHoursOn(input.hours, date);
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
      else if (
        day &&
        member.kind === StaffKind.RESOURCE &&
        member.status === StaffStatus.ACTIVE
      )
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
