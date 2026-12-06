import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { BookingOccupancyService } from '../../../bookings/services/read/booking-occupancy.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { CalendarCalculator } from '../../calculators/calendar.calculator.js';
import { DayBounds } from '../../calculators/day-bounds.js';
import { AvailabilityLoadRequest } from '../../interfaces/availability-load-request.interface.js';
import { AvailabilityWindow } from '../../interfaces/availability-window.interface.js';
import { CalendarShift } from '../../interfaces/calendar-shift.interface.js';
import { Interval } from '../../interfaces/calendar-types.interface.js';
import { blockingEventsWhere } from '../../rules/blocking-events-where.js';

/**
 * Reads what availability depends on for a range in three batch queries (shifts, calendar
 * blocks, active booking items) and indexes it per staff member and local date for
 * `SlotEngine`. Every slot list, check and re-check goes through here.
 */
@Injectable()
export class AvailabilityLoader {
  constructor(
    private readonly db: DatabaseService,
    private readonly staff: StaffService,
    private readonly occupancy: BookingOccupancyService,
    private readonly compute: CalendarCalculator,
  ) {}

  async load(request: AvailabilityLoadRequest): Promise<AvailabilityWindow> {
    const { locationId, timezone, staffIds, from, to, tx } = request;
    if (staffIds.length === 0 || from > to)
      return {
        dates: [],
        shifts: new Map(),
        bookings: new Map(),
        blocks: new Map(),
      };
    const bounds = new DayBounds(timezone);
    const startAt = bounds.of(from).start;
    const endAt = bounds.of(to).end;
    const ids = [...staffIds];
    const [shifts, events, booked] = await Promise.all([
      // Under the slot locks and for one-day checks the shift is read fresh; lists use the
      // schedule cache.
      tx || request.freshShifts
        ? this.staff.listShiftsForStaff(
            ids,
            TimeUtils.dateOnly(from),
            TimeUtils.dateOnly(to),
            tx,
          )
        : this.staff.listShiftsForAvailability(
            locationId,
            ids,
            TimeUtils.dateOnly(from),
            TimeUtils.dateOnly(to),
          ),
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
    ]);
    const range = TimeUtils.enumerateDates(from, to);
    const rangeSet = new Set(range);
    const bookings = new Map<string, Map<string, Interval[]>>();
    for (const item of booked) {
      for (const piece of bounds.pieces(item.startAt, item.endAt, rangeSet))
        this.push(bookings, item.staffId, piece.date, piece.interval);
    }
    return {
      dates: [
        ...new Set(shifts.map((shift) => TimeUtils.dateOnlyStr(shift.date))),
      ].sort(),
      shifts: this.indexShifts(shifts),
      bookings,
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
    shifts: CalendarShift[],
  ): Map<string, Map<string, CalendarShift>> {
    const index = new Map<string, Map<string, CalendarShift>>();
    for (const shift of shifts) {
      let byDate = index.get(shift.staffId);
      if (!byDate) index.set(shift.staffId, (byDate = new Map()));
      byDate.set(TimeUtils.dateOnlyStr(shift.date), shift);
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
