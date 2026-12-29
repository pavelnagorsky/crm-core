import { Injectable } from '@nestjs/common';
import {
  CalendarEvent,
  CalendarEventRepeatType,
  CalendarEventType,
} from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { CalendarEventItemDto } from '../dto/calendar-event-item.dto.js';
import { ClosedTimeItemDto } from '../dto/closed-time-item.dto.js';
import { StaffClosedTimeItemDto } from '../dto/staff-closed-time-item.dto.js';
import { StaffColumn } from '../interfaces/staff-column.interface.js';
import { WorkShift } from '../../staff/interfaces/work-shift.interface.js';
import {
  CalendarEventWithCancellations,
  EventTimes,
  Interval,
} from '../interfaces/calendar-types.interface.js';
import { DayBounds } from './day-bounds.js';
import {
  CALENDAR_DEFAULT_VIEW_END_MINUTES,
  CALENDAR_DEFAULT_VIEW_START_MINUTES,
  CALENDAR_VIEW_LAST_MINUTE,
} from '../constants/calendar-view.constants.js';
import { CalendarViewBoundsInput } from '../interfaces/calendar-view-bounds-input.interface.js';

@Injectable()
export class CalendarCalculator {
  // ─── Event expansion ──────────────────────────────────────────────────────────

  /**
   * One-time blocks are included when their interval overlaps [rangeStart, rangeEnd).
   * Weekly series are expanded onto occurrence dates inside `dates`.
   */
  expandEvents(
    events: CalendarEventWithCancellations[],
    dates: string[],
    timezone: string,
    rangeStart: Date,
    rangeEnd: Date,
    staffNames: ReadonlyMap<string, string>,
    viewerUserId?: string,
  ): CalendarEventItemDto[] {
    return events.flatMap((event) =>
      event.repeatType === CalendarEventRepeatType.NONE
        ? this.expandOneTimeEvent(
            event,
            timezone,
            rangeStart,
            rangeEnd,
            staffNames,
            viewerUserId,
          )
        : this.expandRecurringEvent(
            event,
            dates,
            timezone,
            staffNames,
            viewerUserId,
          ),
    );
  }

  private expandOneTimeEvent(
    event: CalendarEventWithCancellations,
    timezone: string,
    rangeStart: Date,
    rangeEnd: Date,
    staffNames: ReadonlyMap<string, string>,
    viewerUserId?: string,
  ): CalendarEventItemDto[] {
    if (event.startDateTime >= rangeEnd || event.endDateTime <= rangeStart)
      return [];
    const { date, startHHmm, endHHmm } = this.resolveEventTimes(
      event,
      timezone,
    );
    if (this.buildCancelledSet(event).has(date)) return [];
    return [
      this.blockItem(event, date, startHHmm, endHHmm, staffNames, viewerUserId),
    ];
  }

  private expandRecurringEvent(
    event: CalendarEventWithCancellations,
    dates: string[],
    timezone: string,
    staffNames: ReadonlyMap<string, string>,
    viewerUserId?: string,
  ): CalendarEventItemDto[] {
    const times = this.resolveEventTimes(event, timezone);
    return this.occurrenceDatesFrom(event, dates, times.date).map((date) =>
      this.blockItem(
        event,
        date,
        times.startHHmm,
        times.endHHmm,
        staffNames,
        viewerUserId,
      ),
    );
  }

  private blockItem(
    event: CalendarEventWithCancellations,
    date: string,
    startTime: string,
    endTime: string,
    staffNames: ReadonlyMap<string, string>,
    viewerUserId?: string,
  ): CalendarEventItemDto {
    const staffName = event.staffId
      ? (staffNames.get(event.staffId) ?? null)
      : null;
    if (event.type === CalendarEventType.INTEGRATION) {
      return CalendarEventItemDto.integration(
        event,
        date,
        startTime,
        endTime,
        staffName,
      );
    }
    return CalendarEventItemDto.block(
      event,
      date,
      startTime,
      endTime,
      staffName,
      viewerUserId,
    );
  }

  // ─── Block event expansion ────────────────────────────────────────────────────

  /**
   * Builds a staffId → date → blocked intervals index from calendar block events.
   * Events with no staffId are applied to all candidate staff.
   * Midnight-spanning events are split: [blockStart, 24:00) on the start date and [00:00, blockEnd) on the next.
   */
  expandBlockEvents(
    events: CalendarEventWithCancellations[],
    dates: string[],
    staffIds: string[],
    timezone: string,
    bounds = new DayBounds(timezone),
  ): Map<string, Map<string, Interval[]>> {
    const result = new Map<string, Map<string, Interval[]>>();

    const push = (sid: string, date: string, interval: Interval) => {
      if (!result.has(sid)) result.set(sid, new Map());
      const byDate = result.get(sid)!;
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date)!.push(interval);
    };

    const requestedDates = new Set(dates);
    for (const event of events) {
      const {
        date: eventDate,
        startHHmm,
        endHHmm,
      } = this.resolveEventTimes(event, timezone);
      const label = event.title ?? event.reason;
      const targetStaffIds = event.staffId ? [event.staffId] : staffIds;
      if (event.repeatType === CalendarEventRepeatType.NONE) {
        if (this.buildCancelledSet(event).has(eventDate)) continue;
        for (const piece of bounds.pieces(
          event.startDateTime,
          event.endDateTime,
          requestedDates,
        )) {
          for (const staffId of targetStaffIds)
            push(staffId, piece.date, { ...piece.interval, label });
        }
        continue;
      }

      const blockStart = TimeUtils.hhmmToMinutes(startHHmm);
      const blockEnd = TimeUtils.hhmmToMinutes(endHHmm);
      // Include yesterday so a recurring block that crosses midnight still blocks today's early slots.
      const candidateDates =
        blockEnd <= blockStart
          ? [
              ...new Set([
                ...dates,
                ...dates.map((date) => TimeUtils.addDaysStr(date, -1)),
              ]),
            ]
          : dates;
      for (const date of this.occurrenceDatesFrom(
        event,
        candidateDates,
        eventDate,
      )) {
        for (const staffId of targetStaffIds) {
          if (blockEnd > blockStart) {
            push(staffId, date, { start: blockStart, end: blockEnd, label });
          } else {
            if (requestedDates.has(date))
              push(staffId, date, { start: blockStart, end: 1440, label });
            const nextDate = TimeUtils.addDaysStr(date, 1);
            if (requestedDates.has(nextDate))
              push(staffId, nextDate, { start: 0, end: blockEnd, label });
          }
        }
      }
    }

    return result;
  }

  // ─── Occurrence resolution ────────────────────────────────────────────────────

  /** Returns the subset of dates on which the event actually occurs (cancelled occurrences excluded). */
  getOccurrenceDates(
    event: CalendarEventWithCancellations,
    dates: string[],
    timezone: string,
  ): string[] {
    const { date: eventStartStr } = this.resolveEventTimes(event, timezone);
    return event.repeatType === CalendarEventRepeatType.NONE
      ? this.occurrenceDatesOneTime(event, dates, eventStartStr)
      : this.occurrenceDatesFrom(event, dates, eventStartStr);
  }

  private occurrenceDatesOneTime(
    event: CalendarEventWithCancellations,
    dates: string[],
    eventStartStr: string,
  ): string[] {
    const cancelled = this.buildCancelledSet(event);
    return !cancelled.has(eventStartStr) && dates.includes(eventStartStr)
      ? [eventStartStr]
      : [];
  }

  private occurrenceDatesFrom(
    event: CalendarEventWithCancellations,
    dates: string[],
    eventStartStr: string,
  ): string[] {
    const cancelled = this.buildCancelledSet(event);
    const repeatUntilStr = event.repeatUntil
      ? TimeUtils.dateOnlyStr(event.repeatUntil)
      : null;

    return dates.filter((date) => {
      if (date < eventStartStr) return false;
      if (repeatUntilStr && date > repeatUntilStr) return false;
      if (cancelled.has(date)) return false;
      if (event.daysMask) {
        const [y, m, d] = date.split('-').map(Number);
        // daysMask is indexed 0=Mon..6=Sun; isoWeekday returns 1=Mon..7=Sun.
        const dayOfWeek = TimeUtils.isoWeekday(y, m, d) - 1;
        if (event.daysMask[dayOfWeek] !== '1') return false;
      }
      return true;
    });
  }

  // ─── Event time resolution ────────────────────────────────────────────────────

  /** Converts event UTC datetimes to local date and HH:mm times in the given timezone. */
  resolveEventTimes(event: CalendarEvent, timezone: string): EventTimes {
    const startParts = TimeUtils.toZonedParts(event.startDateTime, timezone);
    const endParts = TimeUtils.toZonedParts(event.endDateTime, timezone);
    return {
      date: TimeUtils.zonedDateStr(event.startDateTime, timezone),
      startHHmm: TimeUtils.minutesToHHmm(
        startParts.hour * 60 + startParts.minute,
      ),
      endHHmm: TimeUtils.minutesToHHmm(endParts.hour * 60 + endParts.minute),
    };
  }

  /** Returns a set of cancelled occurrence dates (yyyy-MM-dd) for fast lookup. */
  buildCancelledSet(event: CalendarEventWithCancellations): Set<string> {
    return new Set(
      event.cancelledOccurrences.map((o) =>
        TimeUtils.dateOnlyStr(o.occurrenceDate),
      ),
    );
  }

  // ─── Calendar view ────────────────────────────────────────────────────────────

  /**
   * Computes the calendar view bounds (earliest shift start / latest shift end across all days),
   * the closed-time blocks (gaps within those bounds where no staff is working) and, per staff
   * column, the gaps where that member is not working (no shift is the whole day).
   * Without shifts the bounds come from the shifts nearby, else 09:00-21:00; visits outside the
   * bounds widen them.
   */
  computeViewAndClosedTime(
    dates: string[],
    shifts: WorkShift[],
    columns: readonly StaffColumn[],
    bounds: CalendarViewBoundsInput,
  ): {
    minTime: string;
    maxTime: string;
    closedTime: ClosedTimeItemDto[];
    staffClosedTime: StaffClosedTimeItemDto[];
  } {
    const shiftsByDate = this.groupShiftsByDate(shifts);
    const { viewMin, viewMax } = this.computeViewBounds(
      shifts.length > 0 ? shifts : bounds.nearbyShifts,
      this.visitIntervals(bounds.visits, bounds.timezone),
    );
    return {
      minTime: TimeUtils.minutesToHHmm(viewMin),
      maxTime: TimeUtils.minutesToHHmm(viewMax),
      closedTime: this.computeClosedTime(dates, shiftsByDate, viewMin, viewMax),
      staffClosedTime: this.computeStaffClosedTime(
        dates,
        this.groupShiftsByStaffDate(shifts),
        columns,
        { start: viewMin, end: viewMax },
      ),
    };
  }

  private computeStaffClosedTime(
    dates: string[],
    shiftsByStaffDate: Map<string, Map<string, WorkShift>>,
    columns: readonly StaffColumn[],
    view: Interval,
  ): StaffClosedTimeItemDto[] {
    return columns.flatMap(({ id: staffId, kind }) =>
      dates.flatMap((date) => {
        const shift = shiftsByStaffDate.get(staffId)?.get(date);
        const open = shift
          ? [{ start: shift.startMinute, end: shift.endMinute }]
          : [];
        return this.subtractIntervals(view, open).map((block) => ({
          staffId,
          kind,
          date,
          startTime: TimeUtils.minutesToHHmm(block.start),
          endTime: TimeUtils.minutesToHHmm(block.end),
        }));
      }),
    );
  }

  private computeViewBounds(
    shifts: readonly WorkShift[],
    visits: readonly Interval[],
  ): {
    viewMin: number;
    viewMax: number;
  } {
    let minMinutes = Infinity;
    let maxMinutes = -Infinity;
    for (const s of shifts) {
      minMinutes = Math.min(minMinutes, s.startMinute);
      maxMinutes = Math.max(maxMinutes, s.endMinute);
    }
    if (minMinutes === Infinity) {
      minMinutes = CALENDAR_DEFAULT_VIEW_START_MINUTES;
      maxMinutes = CALENDAR_DEFAULT_VIEW_END_MINUTES;
    }
    for (const visit of visits) {
      minMinutes = Math.min(minMinutes, visit.start);
      maxMinutes = Math.max(maxMinutes, visit.end);
    }
    return { viewMin: minMinutes, viewMax: maxMinutes };
  }

  /** Local minutes of the visits; a visit past midnight runs to the end of its first day. */
  private visitIntervals(
    visits: readonly { startAt: Date; endAt: Date }[],
    timezone: string,
  ): Interval[] {
    return visits.map((visit) => {
      const sameDay =
        TimeUtils.zonedDateStr(visit.startAt, timezone) ===
        TimeUtils.zonedDateStr(visit.endAt, timezone);
      return {
        start: TimeUtils.dateToMinutes(visit.startAt, timezone),
        end: sameDay
          ? TimeUtils.dateToMinutes(visit.endAt, timezone)
          : CALENDAR_VIEW_LAST_MINUTE,
      };
    });
  }

  private computeClosedTime(
    dates: string[],
    shiftsByDate: Map<string, WorkShift[]>,
    viewMin: number,
    viewMax: number,
  ): ClosedTimeItemDto[] {
    const closed: ClosedTimeItemDto[] = [];

    for (const date of dates) {
      const dayShifts = shiftsByDate.get(date) ?? [];
      const openIntervals = dayShifts.map((s) => ({
        start: s.startMinute,
        end: s.endMinute,
      }));
      for (const block of this.subtractIntervals(
        { start: viewMin, end: viewMax },
        openIntervals,
      )) {
        closed.push({
          date,
          startTime: TimeUtils.minutesToHHmm(block.start),
          endTime: TimeUtils.minutesToHHmm(block.end),
        });
      }
    }

    return closed;
  }

  // ─── Interval arithmetic ──────────────────────────────────────────────────────

  /**
   * Returns the gaps inside `view` that are not covered by any of `openIntervals`.
   * Pass shift intervals as `openIntervals` to get the blocked (closed) portions of a day,
   * or pass blocked intervals to get the free (bookable) portions.
   */
  subtractIntervals(view: Interval, openIntervals: Interval[]): Interval[] {
    if (openIntervals.length === 0) return [view];

    const sorted = [...openIntervals]
      .filter((i) => i.start < i.end)
      .sort((a, b) => a.start - b.start);

    const merged: Interval[] = [];
    for (const interval of sorted) {
      const clamped = {
        start: Math.max(interval.start, view.start),
        end: Math.min(interval.end, view.end),
      };
      if (clamped.start >= clamped.end) continue;
      if (
        merged.length === 0 ||
        clamped.start > merged[merged.length - 1].end
      ) {
        merged.push(clamped);
      } else {
        merged[merged.length - 1].end = Math.max(
          merged[merged.length - 1].end,
          clamped.end,
        );
      }
    }

    const closed: Interval[] = [];
    let cursor = view.start;
    for (const open of merged) {
      if (open.start > cursor) closed.push({ start: cursor, end: open.start });
      cursor = Math.max(cursor, open.end);
    }
    if (cursor < view.end) closed.push({ start: cursor, end: view.end });
    return closed;
  }

  /** Groups shifts by date string (yyyy-MM-dd) → array of shifts. Used for calendar view. */
  groupShiftsByDate(shifts: WorkShift[]): Map<string, WorkShift[]> {
    const map = new Map<string, WorkShift[]>();
    for (const shift of shifts) {
      if (!map.has(shift.date)) map.set(shift.date, []);
      map.get(shift.date)!.push(shift);
    }
    return map;
  }

  /** Indexes shifts as staffId → date string → shift. */
  groupShiftsByStaffDate(
    shifts: WorkShift[],
  ): Map<string, Map<string, WorkShift>> {
    const map = new Map<string, Map<string, WorkShift>>();
    for (const shift of shifts) {
      if (!map.has(shift.staffId)) map.set(shift.staffId, new Map());
      map.get(shift.staffId)!.set(shift.date, shift);
    }
    return map;
  }
}
