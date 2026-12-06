import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { SlotConflictReason } from '../enums/slot-conflict-reason.enum.js';
import { AvailabilityWindow } from '../interfaces/availability-window.interface.js';
import { CalendarRescheduleItem } from '../interfaces/calendar-reschedule-item.interface.js';
import { CalendarSlotStart } from '../interfaces/calendar-slot-start.interface.js';
import { Interval } from '../interfaces/calendar-types.interface.js';
import { SlotConflict } from '../interfaces/slot-conflict.interface.js';
import { SlotStartRequest } from '../interfaces/slot-start-request.interface.js';
import { assignStaff } from '../rules/assign-staff.js';
import { hasStaffOverlap } from '../rules/has-staff-overlap.js';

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
   * who are free for it at its time. A start is offered when a team exists (distinct staff for
   * a parallel visit). `limit` stops early: one start is enough to know a day has time.
   */
  starts(
    window: AvailabilityWindow,
    date: string,
    request: SlotStartRequest,
    limit = Infinity,
  ): CalendarSlotStart[] {
    const { items, parallel, candidatesByService, earliestMinute, interval } =
      request;
    const days = new Map<string, StaffDay>();
    for (const candidates of candidatesByService.values()) {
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
    let offset = 0;
    const placed = items.map((item) => {
      const start = parallel ? 0 : offset;
      offset += item.durationMinutes;
      return {
        start,
        duration: item.durationMinutes,
        candidates: candidatesByService.get(item.serviceId) ?? [],
      };
    });
    const envelope = parallel
      ? Math.max(...items.map((item) => item.durationMinutes))
      : offset;

    const starts: CalendarSlotStart[] = [];
    for (
      let minute = this.alignToGrid(
        Math.max(minStart, earliestMinute),
        interval,
      );
      minute + envelope <= maxEnd && starts.length < limit;
      minute += interval
    ) {
      const freeStaffIds = placed.map((item) => {
        const from = minute + item.start;
        const to = from + item.duration;
        const free: string[] = [];
        for (const candidate of item.candidates) {
          const day = days.get(candidate.id);
          if (day && this.fits(day, from, to)) free.push(candidate.id);
        }
        return free;
      });
      const team = assignStaff(
        freeStaffIds.map((staffIds, index) => ({
          itemId: String(index),
          staffIds,
        })),
        parallel,
      );
      if (team) starts.push({ minute, freeStaffIds });
    }
    return starts;
  }

  /**
   * Starts on a date where a booking keeps its staff and the gaps between its items: every
   * item moves by the same amount and must stay inside its day and its staff member's free
   * time. Starts before `earliestStart` are skipped.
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
      const fits = items.every((item) =>
        this.isFree(
          window,
          item.staffId,
          new Date(item.startAt.getTime() + delta),
          new Date(item.endAt.getTime() + delta),
          timezone,
        ),
      );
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
   * The earliest obstacle to a staff member taking [start, end) on the date, in minutes from
   * local midnight; null when the time is free. An end past 1440 runs past midnight.
   */
  conflict(
    window: AvailabilityWindow,
    staffId: string,
    date: string,
    start: number,
    end: number,
  ): SlotConflict | null {
    const conflicts: SlotConflict[] = [];
    const shift = window.shifts.get(staffId)?.get(date);
    if (!shift) {
      conflicts.push({ reason: SlotConflictReason.NO_SHIFT, start, end });
    } else {
      const shiftStart = TimeUtils.timeToMinutes(shift.startTime);
      const shiftEnd = TimeUtils.timeToMinutes(shift.endTime);
      if (start < shiftStart)
        conflicts.push({
          reason: SlotConflictReason.OUTSIDE_SCHEDULE,
          start,
          end: Math.min(shiftStart, end),
        });
      if (end > shiftEnd)
        conflicts.push({
          reason: SlotConflictReason.OUTSIDE_SCHEDULE,
          start: Math.max(shiftEnd, start),
          end,
        });
    }
    const overlapping = (
      intervals: Map<string, Map<string, Interval[]>>,
      reason: SlotConflictReason,
    ) =>
      (intervals.get(staffId)?.get(date) ?? [])
        .filter((interval) => start < interval.end && end > interval.start)
        .map((interval) => ({ reason, ...interval }));
    conflicts.push(
      ...overlapping(window.bookings, SlotConflictReason.BOOKING),
      ...overlapping(window.blocks, SlotConflictReason.BLOCK),
    );
    conflicts.sort((a, b) => a.start - b.start || a.end - b.end);
    return conflicts[0] ?? null;
  }

  private staffDay(
    window: AvailabilityWindow,
    staffId: string,
    date: string,
  ): StaffDay | null {
    const shift = window.shifts.get(staffId)?.get(date);
    if (!shift) return null;
    return {
      start: TimeUtils.timeToMinutes(shift.startTime),
      end: TimeUtils.timeToMinutes(shift.endTime),
      busy: [
        ...(window.bookings.get(staffId)?.get(date) ?? []),
        ...(window.blocks.get(staffId)?.get(date) ?? []),
      ],
    };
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
