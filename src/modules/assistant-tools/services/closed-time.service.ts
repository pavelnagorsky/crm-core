import { Injectable } from '@nestjs/common';
import { Location, StaffStatus } from '@prisma/client';
import { CalendarViewFacade } from '../../calendar/api/calendar-view.facade.js';
import { CalendarFacade } from '../../calendar/calendar.facade.js';
import { CalendarEventItemDto } from '../../calendar/dto/calendar-event-item.dto.js';
import { GetCalendarRequestDto } from '../../calendar/dto/get-calendar-request.dto.js';
import { CalendarItemType } from '../../calendar/enums/calendar-item-type.enum.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffWithAvatar } from '../../staff/interfaces/staff-with-avatar.interface.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { validateDto } from '../../../shared/validation/validate-dto.js';
import { ClosedTimeBlock } from '../interfaces/closed-time-block.interface.js';

/** Closed time of a location day as the calendar shows it, and the staff whose time the tools close. */
@Injectable()
export class ClosedTime {
  constructor(
    private readonly calendarView: CalendarViewFacade,
    private readonly calendar: CalendarFacade,
    private readonly staff: StaffService,
  ) {}

  /**
   * The active staff member or resource of the location; null for another location or an inactive card. The list
   * is the one of the calendar (performers), a location has a few dozen at most.
   */
  async member(
    location: Location,
    staffId: string,
  ): Promise<StaffWithAvatar | null> {
    const members = await this.staff.listInLocation(
      location.id,
      StaffScope.PERFORMERS,
    );
    return (
      members.find(
        (member) =>
          member.id === staffId && member.status === StaffStatus.ACTIVE,
      ) ?? null
    );
  }

  /**
   * Blocks that close time on the day: repeats on it and one-time blocks over it, also those that began earlier.
   * `staffIds` narrows to these staff members, as the calendar filter does.
   */
  async ofDay(
    location: Location,
    day: string,
    staffIds?: string[],
  ): Promise<ClosedTimeBlock[]> {
    const calendar = await this.calendarView.getCalendar(
      location.id,
      validateDto(GetCalendarRequestDto, { from: day, to: day, staffIds }),
    );
    const blocks = calendar.events.filter(
      (event) => event.type === CalendarItemType.BLOCK,
    );
    return Promise.all(
      blocks.map(async (block) => ({
        block,
        lastDay: await this.lastDay(location, block),
      })),
    );
  }

  /** Blocks of one staff member on the day, without those of the whole location. */
  async ofStaffDay(
    location: Location,
    staffId: string,
    day: string,
  ): Promise<ClosedTimeBlock[]> {
    return (await this.ofDay(location, day, [staffId])).filter(
      ({ block }) => block.staffId === staffId,
    );
  }

  /** A repeat lasts its day; a one-time block ends on the day of its end, an end at midnight belongs to the day before. */
  private async lastDay(
    location: Location,
    block: CalendarEventItemDto,
  ): Promise<string> {
    if (block.repeating || !block.entityId) return block.date;
    const event = await this.calendar.findInLocation(
      location.id,
      block.entityId,
    );
    return TimeUtils.zonedDateStr(
      new Date(event.endDateTime.getTime() - 1),
      location.timezone,
    );
  }
}
