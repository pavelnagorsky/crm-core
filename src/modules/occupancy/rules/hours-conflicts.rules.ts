import { WorkShift } from '../../staff/interfaces/work-shift.interface.js';
import { HoursConflictLine } from '../interfaces/hours-conflict-line.interface.js';

function index(shifts: readonly WorkShift[]): Map<string, WorkShift> {
  return new Map(shifts.map((shift) => [`${shift.staffId}|${shift.date}`, shift]));
}

function inside(line: HoursConflictLine, shift: WorkShift | undefined): boolean {
  return (
    shift !== undefined &&
    line.startMinute >= shift.startMinute &&
    line.serviceEndMinute <= shift.endMinute
  );
}

/**
 * Lines that are inside the work of their performer now and outside it with the new hours, by the slot rule: the
 * service must fit, the cleanup after it may be cut by the end of the work. A line that is already
 * outside (a visit at its own time) is not new news. Keeps the order of `lines`.
 */
export function newlyOutsideLines<T extends HoursConflictLine>(
  lines: readonly T[],
  current: readonly WorkShift[],
  draft: readonly WorkShift[],
): T[] {
  const now = index(current);
  const next = index(draft);
  return lines.filter((line) => {
    const key = `${line.staffId}|${line.date}`;
    return inside(line, now.get(key)) && !inside(line, next.get(key));
  });
}
