import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { CalendarViewFacade } from '../../../calendar/api/calendar-view.facade.js';
import { ManualAvailableSlotsRequestDto } from '../../../calendar/dto/manual-available-slots-request.dto.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

/** How many free starts a refusal offers. */
const HINT_STARTS = 5;

/**
 * Free starts of the day for a refusal: «15:00 уже занято. Свободно: 15:30, 16:00». The manual booking dialog's
 * slots, from now on; for a move (bookingId) the booking's own time does not block it.
 */
@Injectable()
export class FreeStarts {
  constructor(private readonly calendarView: CalendarViewFacade) {}

  async around(
    location: Location,
    day: string,
    request: { serviceIds?: string[]; bookingId?: string },
    ownStaffId: string | undefined,
    now: Date,
  ): Promise<string[]> {
    const days = await this.calendarView.getManualAvailableSlots(
      location.id,
      validateDto(ManualAvailableSlotsRequestDto, {
        ...request,
        from: day,
        to: day,
      }),
      ownStaffId,
    );
    return days
      .flatMap((entry) => entry.slots.map((slot) => slot.time))
      .filter(
        (time) =>
          TimeUtils.localToUtc(`${day}T${time}:00`, location.timezone) > now,
      )
      .slice(0, HINT_STARTS);
  }

  /** «Свободно в этот день: 15:30, 16:00.» or that the day is full. */
  text(starts: readonly string[]): string {
    return starts.length
      ? `Свободно в этот день: ${starts.join(', ')}.`
      : 'В этот день свободного времени нет.';
  }
}
