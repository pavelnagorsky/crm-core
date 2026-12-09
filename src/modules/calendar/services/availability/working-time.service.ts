import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/active-business.where.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { CalendarCalculator } from '../../calculators/calendar.calculator.js';
import { DayBounds } from '../../calculators/day-bounds.js';
import { Interval } from '../../interfaces/calendar-types.interface.js';
import { WorkingIntervals } from '../../interfaces/working-intervals.interface.js';
import { blockingEventsWhere } from '../../rules/blocking-events-where.js';

@Injectable()
export class WorkingTimeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly staff: StaffService,
    private readonly locations: LocationService,
    private readonly compute: CalendarCalculator,
  ) {}

  async list(
    locationId: string,
    from: string,
    to: string,
    staffIds?: readonly string[],
  ): Promise<WorkingIntervals> {
    if (staffIds?.length === 0) return new Map();
    const { timezone } = await this.locations.getLocale(locationId);
    const dates = TimeUtils.enumerateDates(from, to);
    const bounds = new DayBounds(timezone);
    const rangeStart = TimeUtils.localToUtc(`${from}T00:00:00`, timezone);
    const rangeEnd = TimeUtils.localToUtc(
      `${TimeUtils.addDaysStr(to, 1)}T00:00:00`,
      timezone,
    );
    const shifts = await this.staff.listShiftsInRange(
      locationId,
      TimeUtils.dateOnly(from),
      TimeUtils.dateOnly(to),
      staffIds ? [...staffIds] : undefined,
    );
    const targetStaffIds = [
      ...new Set([
        ...(staffIds ?? []),
        ...shifts.map((shift) => shift.staffId),
      ]),
    ];
    if (targetStaffIds.length === 0) return new Map();
    const events = await this.db.calendarEvent.findMany({
      where: blockingEventsWhere(
        locationId,
        targetStaffIds,
        rangeStart,
        rangeEnd,
      ),
      include: { cancelledOccurrences: { select: { occurrenceDate: true } } },
    });

    const blocks = this.compute.expandBlockEvents(
      events,
      dates,
      targetStaffIds,
      timezone,
      bounds,
    );
    const working: WorkingIntervals = new Map();
    for (const staffId of targetStaffIds) working.set(staffId, new Map());

    for (const shift of shifts) {
      const date = TimeUtils.dateOnlyStr(shift.date);
      const shiftWindow = {
        start: TimeUtils.timeToMinutes(shift.startTime),
        end: TimeUtils.timeToMinutes(shift.endTime),
      };
      const blocked = blocks.get(shift.staffId)?.get(date) ?? [];
      const intervals = this.compute.subtractIntervals(shiftWindow, blocked);
      const byDate = working.get(shift.staffId) ?? new Map<string, Interval[]>();
      byDate.set(date, intervals);
      working.set(shift.staffId, byDate);
    }

    return working;
  }
}
