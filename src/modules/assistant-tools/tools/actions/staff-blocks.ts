import { Injectable } from '@nestjs/common';
import { Location, StaffStatus } from '@prisma/client';
import { CalendarViewFacade } from '../../../calendar/api/calendar-view.facade.js';
import { CalendarEventItemDto } from '../../../calendar/dto/calendar-event-item.dto.js';
import { GetCalendarRequestDto } from '../../../calendar/dto/get-calendar-request.dto.js';
import { CalendarItemType } from '../../../calendar/enums/calendar-item-type.enum.js';
import { StaffScope } from '../../../staff/enums/staff-scope.enum.js';
import { StaffWithAvatar } from '../../../staff/interfaces/staff-with-avatar.interface.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

/** Closed time of one staff member, as the calendar shows it: blocks of a day and the active staff card. */
@Injectable()
export class StaffBlocks {
  constructor(
    private readonly calendarView: CalendarViewFacade,
    private readonly staff: StaffService,
  ) {}

  /** The active staff member or resource of the location; null for another location or an inactive card. */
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

  /** Blocks of the staff member on the day, occurrences of repeats included; blocks of the whole location left out. */
  async ofDay(
    location: Location,
    staffId: string,
    day: string,
  ): Promise<CalendarEventItemDto[]> {
    const calendar = await this.calendarView.getCalendar(
      location.id,
      validateDto(GetCalendarRequestDto, {
        from: day,
        to: day,
        staffIds: [staffId],
      }),
    );
    return calendar.events.filter(
      (event) =>
        event.type === CalendarItemType.BLOCK &&
        event.staffId === staffId &&
        event.date === day,
    );
  }
}
