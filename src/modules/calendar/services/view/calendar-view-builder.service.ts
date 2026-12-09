import { Injectable } from '@nestjs/common';
import { CalendarEventRepeatType } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/active-business.where.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { CalendarCalculator } from '../../calculators/calendar.calculator.js';
import { CALENDAR_VIEW_NEARBY_SHIFT_DAYS } from '../../constants/calendar-view.constants.js';
import { CalendarEventItemDto } from '../../dto/calendar-event-item.dto.js';
import { GetCalendarRequestDto } from '../../dto/get-calendar-request.dto.js';
import { GetCalendarResponseDto } from '../../dto/get-calendar-response.dto.js';
import { CalendarBookingFeed } from '../../interfaces/calendar-booking-feed.interface.js';

@Injectable()
export class CalendarViewBuilderService {
  constructor(
    private readonly db: DatabaseService,
    private readonly staff: StaffService,
    private readonly locationService: LocationService,
    private readonly compute: CalendarCalculator,
  ) {}

  async getCalendar(
    locationId: string,
    dto: GetCalendarRequestDto,
    feed: CalendarBookingFeed,
  ): Promise<GetCalendarResponseDto> {
    const { timezone } = await this.locationService.getLocale(locationId);

    const rangeStart = TimeUtils.dateOnly(dto.from);
    const rangeEnd = TimeUtils.dateOnly(dto.to);
    const windowStart = TimeUtils.localToUtc(`${dto.from}T00:00:00`, timezone);
    const windowEnd = TimeUtils.localToUtc(
      `${TimeUtils.addDaysStr(dto.to, 1)}T00:00:00`,
      timezone,
    );
    const dates = TimeUtils.enumerateDates(dto.from, dto.to);
    const queryStart = new Date(rangeStart.getTime() - 86_400_000);
    const queryEnd = new Date(rangeEnd.getTime() + 2 * 86_400_000 - 1);

    const [shifts, directory, blocks] = await Promise.all([
      this.staff.listShiftsInRange(
        locationId,
        rangeStart,
        rangeEnd,
        dto.staffIds,
      ),
      this.staff.listActiveWithServices(locationId),
      this.db.calendarEvent.findMany({
        where: {
          location: ACTIVE_LOCATION_WHERE,
          locationId,
          AND: [
            ...(dto.staffIds?.length
              ? [{ OR: [{ staffId: null }, { staffId: { in: dto.staffIds } }] }]
              : []),
            {
              OR: [
                {
                  repeatType: CalendarEventRepeatType.NONE,
                  startDateTime: { lte: queryEnd },
                  endDateTime: { gte: queryStart },
                },
                {
                  repeatType: { not: CalendarEventRepeatType.NONE },
                  startDateTime: { lte: queryEnd },
                  OR: [
                    { repeatUntil: null },
                    { repeatUntil: { gte: rangeStart } },
                  ],
                },
              ],
            },
          ],
        },
        include: { cancelledOccurrences: { select: { occurrenceDate: true } } },
      }),
    ]);

    const staffIds = [
      ...new Set(
        blocks.flatMap((event) => (event.staffId ? [event.staffId] : [])),
      ),
    ];
    const staffNames = staffIds.length
      ? await this.staff.namesByIds(staffIds)
      : new Map<string, string>();
    // Staff columns: active staff of the location, narrowed to the requested ones.
    const requested = dto.staffIds?.length ? new Set(dto.staffIds) : null;
    const columnStaffIds = directory
      .filter((member) => !requested || requested.has(member.id))
      .map((member) => member.id);
    const nearbyShifts =
      shifts.length > 0
        ? []
        : await this.staff.listShiftsInRange(
            locationId,
            TimeUtils.dateOnly(
              TimeUtils.addDaysStr(dto.from, -CALENDAR_VIEW_NEARBY_SHIFT_DAYS),
            ),
            TimeUtils.dateOnly(
              TimeUtils.addDaysStr(dto.to, CALENDAR_VIEW_NEARBY_SHIFT_DAYS),
            ),
          );
    const { minTime, maxTime, closedTime, staffClosedTime } =
      this.compute.computeViewAndClosedTime(dates, shifts, columnStaffIds, {
        nearbyShifts,
        visits: feed.bookings,
        timezone,
      });
    return {
      range: { from: dto.from, to: dto.to },
      timezone,
      view: { minTime, maxTime },
      closedTime,
      staffClosedTime,
      events: [
        ...this.compute.expandEvents(
          blocks,
          dates,
          timezone,
          windowStart,
          windowEnd,
          staffNames,
        ),
        ...feed.bookings.map((booking) =>
          CalendarEventItemDto.booking(booking, timezone),
        ),
      ],
    };
  }
}
