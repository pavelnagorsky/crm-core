import { Injectable } from '@nestjs/common';
import { TeamBookingDraft } from '@prisma/client';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { validateDto } from '../../../shared/validation/validate-dto.js';
import { CalendarViewFacade } from '../../calendar/api/calendar-view.facade.js';
import { ManualAvailableSlotsRequestDto } from '../../calendar/dto/manual-available-slots-request.dto.js';
import { SHOWN_DAYS } from '../constants/team-bot-booking.constants.js';
import { DraftTimesStepDto } from '../dto/draft-times-step.dto.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import {
  chosenServices,
  isHourly,
  performersOf,
  visitMinutes,
} from '../rules/draft-services.js';
import { shownDayOf } from '../rules/draft-step.js';

/** The step «Время»: two weeks with free time, one request. */
@Injectable()
export class DraftTimes {
  constructor(private readonly calendar: CalendarViewFacade) {}

  /** `tooLong`: nothing of the visit fits the free window, so the whole day is given. */
  async view(
    draft: TeamBookingDraft,
    context: DraftContext,
  ): Promise<{ times: DraftTimesStepDto; tooLong: boolean }> {
    const { location, now, today, catalog, ownStaffId } = context;
    const chosenDay = shownDayOf(draft);
    const from = weeksOf(chosenDay ?? today, today);
    const to = TimeUtils.addDaysStr(from, SHOWN_DAYS - 1);
    const services = chosenServices(catalog, draft.serviceIds);
    const hourly = services.find(isHourly);
    const free = await this.calendar.getManualAvailableSlots(
      location.id,
      validateDto(ManualAvailableSlotsRequestDto, {
        serviceIds: draft.serviceIds,
        from,
        to,
        ...(draft.staffId && { staffId: draft.staffId }),
        ...(hourly &&
          draft.durationMinutes && {
            durations: `${hourly.id}:${draft.durationMinutes}`,
          }),
      }),
    );
    const passed = TimeUtils.zonedDateTimeStr(now, location.timezone).slice(
      11,
      16,
    );
    const byDay = new Map(
      free.map(({ date, slots }) => [
        date,
        slots
          .map(({ time }) => time)
          .filter((time) => date > today || time > passed),
      ]),
    );
    const days = TimeUtils.enumerateDates(from, to).map((day) => ({
      day,
      free: !!byDay.get(day)?.length,
    }));
    const day = chosenDay ?? days.find((row) => row.free)?.day ?? null;
    const times = (day && byDay.get(day)) || [];
    const fitting = inWindow(times, draft, visitMinutes(services, draft));
    return {
      times: {
        days,
        day,
        times: fitting?.length ? fitting : times,
        inWindow: !!fitting?.length,
        canChooseStaff:
          !ownStaffId && performersOf(catalog, draft.serviceIds).length > 1,
      },
      tooLong: fitting?.length === 0,
    };
  }
}

/** The first day of the two weeks the day is in, counted from today. */
function weeksOf(day: string, today: string): string {
  const days = differenceInCalendarDays(parseISO(day), parseISO(today));
  return TimeUtils.addDaysStr(
    today,
    Math.max(0, Math.floor(days / SHOWN_DAYS)) * SHOWN_DAYS,
  );
}

/** Starts of a visit that ends inside the window; null without a window. */
function inWindow(
  times: string[],
  { windowFrom, windowTo }: TeamBookingDraft,
  minutes: number,
): string[] | null {
  if (!windowFrom || !windowTo) return null;
  const last = TimeUtils.hhmmToMinutes(windowTo) - minutes;
  return times.filter(
    (time) => time >= windowFrom && TimeUtils.hhmmToMinutes(time) <= last,
  );
}
