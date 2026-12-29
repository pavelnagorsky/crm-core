import { Injectable } from '@nestjs/common';
import { BookingStatus, StaffKind, StaffStatus } from '@prisma/client';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { shortFullName } from '../../../clients/rules/client-short-name.rules.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OccupancyReadService } from '../../../occupancy/services/occupancy-read.service.js';
import { StaffScope } from '../../../staff/enums/staff-scope.enum.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { CalendarEventItemDto } from '../../dto/calendar-event-item.dto.js';
import { CalendarItemType } from '../../enums/calendar-item-type.enum.js';
import { DayBoardBooking } from '../../interfaces/day-board-booking.interface.js';
import { DayBoardShift } from '../../interfaces/day-board-shift.interface.js';
import { DayBoardStaff } from '../../interfaces/day-board-staff.interface.js';
import { DayBoard } from '../../interfaces/day-board.interface.js';
import { CalendarViewFacade } from '../calendar-view.facade.js';

const NO_NAME = 'Без имени';
/** The free time of today starts on such a minute: «16:57» is no time to offer. */
const FREE_STEP_MINUTES = 5;
/** How far the next shift is looked for. */
const NEXT_SHIFT_DAYS = 14;

/**
 * The day of a location for the Telegram bot. Nothing is computed here: bookings are the cards of the calendar, shifts
 * and free windows are those of the calendar load, only the current moment is rounded up.
 */
@Injectable()
export class DayBoardService {
  constructor(
    private readonly calendar: CalendarViewFacade,
    private readonly occupancy: OccupancyReadService,
    private readonly staff: StaffService,
    private readonly locations: LocationService,
  ) {}

  /** `staffId` - only this person or place. */
  async read(
    locationId: string,
    day: string,
    staffId: string | undefined,
    now = new Date(),
  ): Promise<DayBoard> {
    const staffIds = staffId ? [staffId] : undefined;
    const [{ timezone }, members, load, calendar] = await Promise.all([
      this.locations.getLocale(locationId),
      this.staff.listInLocation(locationId, StaffScope.PERFORMERS),
      this.occupancy.calendarLoad(
        locationId,
        day,
        day,
        staffIds,
        now,
        false,
        StaffScope.PERFORMERS,
      ),
      this.calendar.getCalendar(locationId, { from: day, to: day, staffIds }),
    ]);
    const work = new Map(load.days[0].staff.map((row) => [row.staffId, row]));
    const visits = calendar.events.filter(
      (card) => card.date === day && isVisit(card),
    );
    const cardsOf = (id: string) =>
      visits.filter((card) => card.staffId === id);
    const shown = members.filter(
      (member) =>
        (!staffId || member.id === staffId) &&
        (member.status === StaffStatus.ACTIVE || cardsOf(member.id).length > 0),
    );
    const at = {
      today: TimeUtils.zonedDateStr(now, timezone),
      minute: TimeUtils.dateToMinutes(now, timezone),
    };
    const own = staffId ? work.get(staffId) : undefined;
    return {
      day,
      nextShift:
        staffId && !own?.shiftStart
          ? await this.nextShift(locationId, day, staffId, now)
          : null,
      staff: [
        ...shown.filter((member) => member.kind === StaffKind.PERSON),
        ...shown.filter((member) => member.kind === StaffKind.RESOURCE),
      ].map(({ id, name, kind }) => {
        const row = work.get(id);
        return {
          id,
          name,
          kind,
          shift:
            row?.shiftStart && row.shiftEnd
              ? { from: row.shiftStart, to: row.shiftEnd }
              : null,
          bookings: cardsOf(id)
            .sort((a, b) => a.startTime.localeCompare(b.startTime))
            .map((card) => boardBooking(card, day, at)),
          free: freeWindows(row?.freeWindows ?? [], day, at),
        };
      }),
    };
  }

  private async nextShift(
    locationId: string,
    day: string,
    staffId: string,
    now: Date,
  ): Promise<DayBoardShift | null> {
    const { days } = await this.occupancy.calendarLoad(
      locationId,
      TimeUtils.addDaysStr(day, 1),
      TimeUtils.addDaysStr(day, NEXT_SHIFT_DAYS),
      [staffId],
      now,
      false,
      StaffScope.PERFORMERS,
    );
    for (const { date, staff } of days) {
      const row = staff.find((item) => item.staffId === staffId);
      if (row?.shiftStart && row.shiftEnd)
        return { day: date, from: row.shiftStart, to: row.shiftEnd };
    }
    return null;
  }
}

function freeWindows(
  windows: readonly { start: string; end: string }[],
  day: string,
  { today, minute }: { today: string; minute: number },
): DayBoardStaff['free'] {
  const soonest =
    day === today
      ? Math.ceil(minute / FREE_STEP_MINUTES) * FREE_STEP_MINUTES
      : 0;
  // A window of the load is at least one slot long, so something is always left of it.
  return windows.map(({ start, end }) => ({
    from:
      TimeUtils.hhmmToMinutes(start) < soonest
        ? TimeUtils.minutesToHHmm(soonest)
        : start,
    to: end,
  }));
}

function isVisit(card: CalendarEventItemDto): boolean {
  return (
    card.type === CalendarItemType.BOOKING ||
    card.type === CalendarItemType.GROUP_SESSION
  );
}

function boardBooking(
  card: CalendarEventItemDto,
  day: string,
  { today, minute }: { today: string; minute: number },
): DayBoardBooking {
  const reached = (time: string) =>
    day < today || (day === today && TimeUtils.hhmmToMinutes(time) <= minute);
  const start = card.startTime;
  // A visit past midnight ends on the next day.
  const past = card.endTime > start ? reached(card.endTime) : day < today;
  if (card.type === CalendarItemType.GROUP_SESSION)
    return {
      visit: card.entityId!,
      time: start,
      endTime: card.endTime,
      group: true,
      title: card.title ?? '',
      note: `${card.seatsTaken ?? 0} из ${card.seats ?? 0} мест`,
      waiting: false,
      noShow: false,
      past,
    };
  return {
    visit: card.entityId!,
    time: start,
    endTime: card.endTime,
    group: false,
    title: shortFullName(card.clientName) ?? NO_NAME,
    note: card.subtitle ?? '',
    waiting: card.status === BookingStatus.PENDING && !reached(start),
    noShow: card.status === BookingStatus.NO_SHOW,
    past,
  };
}
