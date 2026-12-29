import { Injectable } from '@nestjs/common';
import { CalendarEventRepeatType, CalendarEventType } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { LocationService } from '../../../location/services/location.service.js';
import { CalendarCalculator } from '../../calculators/calendar.calculator.js';
import { DayBounds } from '../../calculators/day-bounds.js';
import { BLOCK_CONFLICTS_HORIZON_DAYS } from '../../constants/block-conflicts.constants.js';
import { BlockConflictsRequestDto } from '../../dto/block-conflicts-request.dto.js';
import { BlockInterval } from '../../interfaces/block-interval.interface.js';
import {
  CalendarEventWithCancellations,
  Interval,
} from '../../interfaces/calendar-types.interface.js';

/** Key of a block of the whole location in the expansion by staff. */
const WHOLE_LOCATION = '';

/**
 * The time a block would take before it is saved: one-time as given, a repeat unrolled day by
 * day for `BLOCK_CONFLICTS_HORIZON_DAYS` from its start, by the same rules as the calendar.
 */
@Injectable()
export class BlockIntervalService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly compute: CalendarCalculator,
  ) {}

  async expand(
    locationId: string,
    dto: BlockConflictsRequestDto,
  ): Promise<BlockInterval[]> {
    // The API takes the block in the location wall time, as it is saved (CalendarEventService).
    const { timezone } = await this.locations.getLocale(locationId);
    const startAt = TimeUtils.localToUtc(dto.startDateTime, timezone);
    const endAt = TimeUtils.localToUtc(dto.endDateTime, timezone);
    const staffIds: (string | null)[] = dto.staffIds?.length
      ? dto.staffIds
      : [null];
    if (dto.repeatType === CalendarEventRepeatType.NONE)
      return endAt > startAt
        ? staffIds.map((staffId) => ({ staffId, startAt, endAt }))
        : [];

    const cancelledOccurrences = dto.excludeEventId
      ? await this.db.calendarEventCancelledOccurrence.findMany({
          where: {
            eventId: dto.excludeEventId,
            event: { locationId, location: ACTIVE_LOCATION_WHERE },
          },
          select: { occurrenceDate: true },
        })
      : [];
    const firstDate = TimeUtils.zonedDateStr(startAt, timezone);
    const dates = TimeUtils.enumerateDates(
      firstDate,
      TimeUtils.addDaysStr(firstDate, BLOCK_CONFLICTS_HORIZON_DAYS - 1),
    );
    const events = staffIds.map((staffId): CalendarEventWithCancellations => ({
      id: dto.excludeEventId ?? 'new-block',
      locationId,
      staffId,
      type: CalendarEventType.BLOCK,
      reason: null,
      title: null,
      notes: null,
      repeatType: dto.repeatType,
      startDateTime: startAt,
      endDateTime: endAt,
      daysMask: dto.daysMask ?? null,
      repeatUntil: dto.repeatUntil ? new Date(dto.repeatUntil) : null,
      createdByUserId: null,
      createdAt: startAt,
      updatedAt: startAt,
      cancelledOccurrences,
    }));
    const bounds = new DayBounds(timezone);
    const byStaff = this.compute.expandBlockEvents(
      events,
      dates,
      [WHOLE_LOCATION],
      timezone,
      bounds,
    );
    return [...byStaff].flatMap(([staffKey, byDate]) =>
      [...byDate].flatMap(([date, intervals]) =>
        intervals.map((interval) => ({
          staffId: staffKey === WHOLE_LOCATION ? null : staffKey,
          ...this.instants(date, interval, bounds),
        })),
      ),
    );
  }

  private instants(
    date: string,
    interval: Interval,
    bounds: DayBounds,
  ): { startAt: Date; endAt: Date } {
    const day = bounds.of(date);
    const at = (minutes: number) =>
      minutes >= 1440
        ? day.end
        : new Date(day.start.getTime() + minutes * 60_000);
    return { startAt: at(interval.start), endAt: at(interval.end) };
  }
}
