import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { BookingOccupancyService } from '../../../bookings/services/read/booking-occupancy.service.js';
import { GroupSessionOccupancyService } from '../../../group-sessions/services/read/group-session-occupancy.service.js';
import { WorkShift } from '../../../staff/interfaces/work-shift.interface.js';
import { StaffScheduleService } from '../../../staff/services/staff-schedule.service.js';
import { CalendarCalculator } from '../../calculators/calendar.calculator.js';
import { DayBounds } from '../../calculators/day-bounds.js';
import { AvailabilityLoadRequest } from '../../interfaces/availability-load-request.interface.js';
import { AvailabilityWindow } from '../../interfaces/availability-window.interface.js';
import { Interval } from '../../interfaces/calendar-types.interface.js';
import { blockingEventsWhere } from '../../rules/blocking-events-where.js';

/**
 * Reads what availability depends on for a range in four batch queries (shifts, calendar
 * blocks, active booking items, group sessions) and indexes it per staff member and local date for
 * `SlotEngine`. Every slot list, check and re-check goes through here.
 */
@Injectable()
export class AvailabilityLoader {
  constructor(
    private readonly db: DatabaseService,
    private readonly schedule: StaffScheduleService,
    private readonly occupancy: BookingOccupancyService,
    private readonly groupSessions: GroupSessionOccupancyService,
    private readonly compute: CalendarCalculator,
  ) {}

  async load(request: AvailabilityLoadRequest): Promise<AvailabilityWindow> {
    const { locationId, timezone, staffIds, from, to, tx } = request;
    if (staffIds.length === 0 || from > to)
      return {
        dates: [],
        shifts: new Map(),
        bookings: new Map(),
        sessions: new Map(),
        blocks: new Map(),
      };
    const bounds = new DayBounds(timezone);
    const startAt = bounds.of(from).start;
    const endAt = bounds.of(to).end;
    const ids = [...staffIds];
    const [shifts, events, booked, held] = await Promise.all([
      // Under the slot locks and for one-day checks the work is read fresh; lists use the
      // schedule cache.
      this.schedule.effectiveShifts(locationId, from, to, {
        staffIds: ids,
        tx,
        cached: !tx && !request.freshShifts,
      }),
      (tx ?? this.db).calendarEvent.findMany({
        where: blockingEventsWhere(locationId, ids, startAt, endAt),
        include: { cancelledOccurrences: { select: { occurrenceDate: true } } },
      }),
      this.occupancy.listBooked(
        {
          locationId,
          staffIds: ids,
          startAt,
          endAt,
          excludeItemIds: request.excludeItemIds,
        },
        tx,
      ),
      this.groupSessions.listHeld(
        {
          locationId,
          staffIds: ids,
          startAt,
          endAt,
          excludeSessionIds: request.excludeSessionIds,
        },
        tx,
      ),
    ]);
    const range = TimeUtils.enumerateDates(from, to);
    const rangeSet = new Set(range);
    const byStaffDay = (
      items: readonly {
        staffId: string;
        startAt: Date;
        endAt: Date;
        serviceTitle: string;
      }[],
    ) => {
      const index = new Map<string, Map<string, Interval[]>>();
      for (const item of items)
        for (const piece of bounds.pieces(item.startAt, item.endAt, rangeSet))
          this.push(index, item.staffId, piece.date, {
            ...piece.interval,
            label: item.serviceTitle,
          });
      return index;
    };
    return {
      dates: [...new Set(shifts.map((shift) => shift.date))].sort(),
      shifts: this.indexShifts(shifts),
      bookings: byStaffDay(booked),
      sessions: byStaffDay(held),
      blocks: this.compute.expandBlockEvents(
        events,
        range,
        ids,
        timezone,
        bounds,
      ),
    };
  }

  private indexShifts(
    shifts: WorkShift[],
  ): Map<string, Map<string, WorkShift>> {
    const index = new Map<string, Map<string, WorkShift>>();
    for (const shift of shifts) {
      let byDate = index.get(shift.staffId);
      if (!byDate) index.set(shift.staffId, (byDate = new Map()));
      byDate.set(shift.date, shift);
    }
    return index;
  }

  private push(
    index: Map<string, Map<string, Interval[]>>,
    staffId: string,
    date: string,
    interval: Interval,
  ): void {
    let byDate = index.get(staffId);
    if (!byDate) index.set(staffId, (byDate = new Map()));
    const list = byDate.get(date);
    if (list) list.push(interval);
    else byDate.set(date, [interval]);
  }
}
