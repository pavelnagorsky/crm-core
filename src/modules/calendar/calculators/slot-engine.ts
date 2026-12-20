import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { lineInterval } from '../rules/line-interval.js';
import { SlotConflictReason } from '../enums/slot-conflict-reason.enum.js';
import { AvailabilityWindow } from '../interfaces/availability-window.interface.js';
import { CalendarRescheduleItem } from '../interfaces/calendar-reschedule-item.interface.js';
import { CalendarSlotStart } from '../interfaces/calendar-slot-start.interface.js';
import { Interval } from '../interfaces/calendar-types.interface.js';
import { LineTiming } from '../interfaces/line-timing.interface.js';
import { SlotConflict } from '../interfaces/slot-conflict.interface.js';
import { StaffTimeConflict } from '../interfaces/staff-time-conflict.interface.js';
import { StaffTimeItem } from '../interfaces/staff-time-item.interface.js';
import { SlotStartRequest } from '../interfaces/slot-start-request.interface.js';
import { DayBounds } from './day-bounds.js';
import { assignStaff } from '../rules/assign-staff.js';
import { hasStaffOverlap } from '../rules/has-staff-overlap.js';
import { stageLayout } from '../rules/stage-layout.js';

const MINUTE_MS = 60_000;

/** A staff member's working day: shift bounds and the time already taken. */
interface StaffDay {
  start: number;
  end: number;
  busy: Interval[];
}

/**
 * The one slot engine: free starts of a visit, the obstacle at a given start, and whether an
 * instant range is free. Pure: it reads only the window `AvailabilityLoader` built. Private to
 * the calendar module.
 */
@Injectable()
export class SlotEngine {
  /**
   * Free starts of a visit on a date, on the slot grid, each with the candidates of every item
   * who are free for it at its time. A start is offered when a team exists (distinct staff
   * within a stage). `limit` stops early: one start is enough to know a day has time.
   */
  starts(
    window: AvailabilityWindow,
    date: string,
    request: SlotStartRequest,
    limit = Infinity,
  ): CalendarSlotStart[] {
    const { items, candidatesByLine, earliestMinute, interval } = request;
    const days = new Map<string, StaffDay>();
    for (const candidates of candidatesByLine) {
      for (const candidate of candidates) {
        if (days.has(candidate.id)) continue;
        const day = this.staffDay(window, candidate.id, date);
        if (day) days.set(candidate.id, day);
      }
    }
    if (days.size === 0) return [];
    let minStart = Infinity;
    let maxEnd = -Infinity;
    for (const day of days.values()) {
      minStart = Math.min(minStart, day.start);
      maxEnd = Math.max(maxEnd, day.end);
    }
    const { offsets, serviceEnvelope } = stageLayout(items);
    const placed = items.map((item, index) => ({
      start: offsets[item.stage],
      timing: item,
      candidates: candidatesByLine[index] ?? [],
    }));

    const starts: CalendarSlotStart[] = [];
    for (
      let minute = this.alignToGrid(
        Math.max(minStart, earliestMinute),
        interval,
      );
      minute + serviceEnvelope <= maxEnd && starts.length < limit;
      minute += interval
    ) {
      const freeStaffIds = placed.map((item) => {
        const from = minute + item.start;
        const free: string[] = [];
        for (const candidate of item.candidates) {
          const day = days.get(candidate.id);
          if (day && this.lineFits(day, from, item.timing))
            free.push(candidate.id);
        }
        return free;
      });
      const team = assignStaff(
        freeStaffIds.map((staffIds, index) => ({
          itemId: String(index),
          stage: items[index].stage,
          staffIds,
        })),
      );
      if (team) starts.push({ minute, freeStaffIds });
    }
    return starts;
  }

  /**
   * Starts on a date where a booking keeps its staff and the gaps between its items: every
   * item moves by the same amount and must stay inside its day and its staff member's free
   * time. A line with its timing gets its end laid again at the new start (the buffer cut by the
   * shift, docs/resources-rental-tech.md 5.1); a custom time line keeps its length. Starts before
   * `earliestStart` are skipped.
   */
  rescheduleStarts(
    window: AvailabilityWindow,
    date: string,
    items: CalendarRescheduleItem[],
    earliestStart: Date,
    interval: number,
    timezone: string,
  ): number[] {
    if (!items.length || hasStaffOverlap(items)) return [];
    const originalStart = Math.min(
      ...items.map((item) => item.startAt.getTime()),
    );
    const result: number[] = [];
    for (let minute = 0; minute < 1440; minute += interval) {
      const startAt = TimeUtils.localToUtc(
        `${date}T${TimeUtils.minutesToHHmm(minute)}:00`,
        timezone,
      );
      // A start that the clock skips (the spring change) does not exist.
      if (
        startAt < earliestStart ||
        TimeUtils.dateToMinutes(startAt, timezone) !== minute
      )
        continue;
      const delta = startAt.getTime() - originalStart;
      const fits = items.every((item) => {
        const start = new Date(item.startAt.getTime() + delta);
        const end = item.timing
          ? this.lineEnd(window, item.staffId, start, item.timing, timezone)
          : new Date(item.endAt.getTime() + delta);
        return this.isFree(window, item.staffId, start, end, timezone);
      });
      if (fits) result.push(minute);
    }
    return result;
  }

  /**
   * Whether a staff member can take [startAt, endAt): inside one local day (the end may be
   * midnight), inside the shift of that day, and clear of visits and blocks.
   */
  isFree(
    window: AvailabilityWindow,
    staffId: string,
    startAt: Date,
    endAt: Date,
    timezone: string,
  ): boolean {
    if (endAt <= startAt) return false;
    const date = TimeUtils.zonedDateStr(startAt, timezone);
    const nextMidnight = TimeUtils.localToUtc(
      `${TimeUtils.addDaysStr(date, 1)}T00:00:00`,
      timezone,
    );
    if (endAt > nextMidnight) return false;
    const day = this.staffDay(window, staffId, date);
    if (!day) return false;
    const end =
      endAt.getTime() === nextMidnight.getTime()
        ? 1440
        : TimeUtils.dateToMinutes(endAt, timezone);
    return this.fits(day, TimeUtils.dateToMinutes(startAt, timezone), end);
  }

  /**
   * Where a line started at `startAt` ends for the staff member: the service, then the buffer
   * cut by the end of the shift of that local date (docs/resources-rental-tech.md 5.1). No
   * shift: the buffer stays whole, the line is not free anyway.
   */
  lineEnd(
    window: AvailabilityWindow,
    staffId: string,
    startAt: Date,
    timing: LineTiming,
    timezone: string,
  ): Date {
    const date = TimeUtils.zonedDateStr(startAt, timezone);
    const shift = window.shifts.get(staffId)?.get(date);
    const shiftEndMs = shift
      ? this.shiftEndMs(date, shift.endMinute, timezone)
      : null;
    return new Date(
      lineInterval(
        startAt.getTime(),
        timing.serviceMinutes,
        timing.bufferMinutes,
        shiftEndMs,
      ).endMs,
    );
  }

  /**
   * The earliest obstacle to a staff member taking a line that starts at `start` on the date,
   * in minutes from local midnight; null when the time is free. The service must fit in the
   * shift; the service and the buffer cut by the shift end must be clear of visits and blocks.
   * `end` of the result is where the line ends. An end past 1440 runs past midnight.
   */
  conflict(
    window: AvailabilityWindow,
    staffId: string,
    date: string,
    start: number,
    timing: LineTiming,
  ): { conflict: SlotConflict | null; end: number } {
    const conflicts: SlotConflict[] = [];
    const shift = window.shifts.get(staffId)?.get(date);
    const serviceEnd = start + timing.serviceMinutes;
    const end = this.lineEndMinute(start, timing, shift?.endMinute ?? null);
    if (!shift) {
      conflicts.push({ reason: SlotConflictReason.NO_SHIFT, start, end });
    } else {
      const shiftStart = shift.startMinute;
      const shiftEnd = shift.endMinute;
      if (start < shiftStart)
        conflicts.push({
          reason: SlotConflictReason.OUTSIDE_SCHEDULE,
          start,
          end: Math.min(shiftStart, serviceEnd),
        });
      if (serviceEnd > shiftEnd)
        conflicts.push({
          reason: SlotConflictReason.OUTSIDE_SCHEDULE,
          start: Math.max(shiftEnd, start),
          end: serviceEnd,
        });
    }
    conflicts.push(
      ...this.busyDuring(window, staffId, date, start, end).map(
        ({ reason, start, end }) => ({ reason, start, end }),
      ),
    );
    conflicts.sort((a, b) => a.start - b.start || a.end - b.end);
    return { conflict: conflicts[0] ?? null, end };
  }

  /**
   * What takes the staff member's time in [startAt, endAt), or null. The shift does not matter:
   * a group session is working time by itself (docs/companies-groups-tech.md, 4.2).
   */
  busyWith(
    window: AvailabilityWindow,
    item: StaffTimeItem,
    timezone: string,
  ): Pick<StaffTimeConflict<unknown>, 'reason' | 'label'> | null {
    const bounds = new DayBounds(timezone);
    const dates = new Set(
      TimeUtils.enumerateDates(
        TimeUtils.zonedDateStr(item.startAt, timezone),
        TimeUtils.zonedDateStr(item.endAt, timezone),
      ),
    );
    for (const { date, interval } of bounds.pieces(
      item.startAt,
      item.endAt,
      dates,
    )) {
      const [first] = this.busyDuring(
        window,
        item.staffId,
        date,
        interval.start,
        interval.end,
      ).sort((a, b) => a.start - b.start);
      if (first) return { reason: first.reason, label: first.label ?? null };
    }
    return null;
  }

  /** Visits, group sessions and blocks of a staff member that overlap [start, end) of the date. */
  private busyDuring(
    window: AvailabilityWindow,
    staffId: string,
    date: string,
    start: number,
    end: number,
  ): (SlotConflict & Pick<Interval, 'label'>)[] {
    const overlapping = (
      intervals: Map<string, Map<string, Interval[]>>,
      reason: SlotConflictReason,
    ) =>
      (intervals.get(staffId)?.get(date) ?? [])
        .filter((interval) => start < interval.end && end > interval.start)
        .map((interval) => ({ reason, ...interval }));
    return [
      ...overlapping(window.bookings, SlotConflictReason.BOOKING),
      ...overlapping(window.sessions, SlotConflictReason.GROUP_SESSION),
      ...overlapping(window.blocks, SlotConflictReason.BLOCK),
    ];
  }

  private staffDay(
    window: AvailabilityWindow,
    staffId: string,
    date: string,
  ): StaffDay | null {
    const shift = window.shifts.get(staffId)?.get(date);
    if (!shift) return null;
    return {
      start: shift.startMinute,
      end: shift.endMinute,
      busy: [
        ...(window.bookings.get(staffId)?.get(date) ?? []),
        ...(window.sessions.get(staffId)?.get(date) ?? []),
        ...(window.blocks.get(staffId)?.get(date) ?? []),
      ],
    };
  }

  /** The rule of the line (lineInterval) in minutes of a local day: the service inside the shift, its time free. */
  private lineFits(day: StaffDay, start: number, timing: LineTiming): boolean {
    if (start + timing.serviceMinutes > day.end) return false;
    return this.fits(day, start, this.lineEndMinute(start, timing, day.end));
  }

  private lineEndMinute(
    start: number,
    timing: LineTiming,
    shiftEnd: number | null,
  ): number {
    const { endMs } = lineInterval(
      start * MINUTE_MS,
      timing.serviceMinutes,
      timing.bufferMinutes,
      shiftEnd === null ? null : shiftEnd * MINUTE_MS,
    );
    return endMs / MINUTE_MS;
  }

  /** The shift end of a local date as an instant; 1440 is the next midnight. */
  private shiftEndMs(
    date: string,
    endMinute: number,
    timezone: string,
  ): number {
    return endMinute >= 1440
      ? TimeUtils.localToUtc(
          `${TimeUtils.addDaysStr(date, 1)}T00:00:00`,
          timezone,
        ).getTime()
      : TimeUtils.localToUtc(
          `${date}T${TimeUtils.minutesToHHmm(endMinute)}:00`,
          timezone,
        ).getTime();
  }

  private fits(day: StaffDay, start: number, end: number): boolean {
    if (start < day.start || end > day.end) return false;
    return !day.busy.some((busy) => start < busy.end && end > busy.start);
  }

  /** Rounds `from` up to the slot grid (multiples of `interval` from local midnight). */
  private alignToGrid(from: number, interval: number): number {
    return Math.ceil(from / interval) * interval;
  }
}
