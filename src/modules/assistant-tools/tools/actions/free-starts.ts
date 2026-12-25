import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { CalendarViewFacade } from '../../../calendar/api/calendar-view.facade.js';
import { ManualAvailableSlotsRequestDto } from '../../../calendar/dto/manual-available-slots-request.dto.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

interface StartsRequest {
  serviceIds?: string[];
  bookingId?: string;
  staffId?: string;
}

/** How many free starts a refusal offers. */
const HINT_STARTS = 5;

/**
 * Free starts of the day for a refusal: «15:00 уже занято. Ближайшее свободное: 14:30, 16:00». The manual booking dialog's
 * slots, from now on; for a move (bookingId) the booking's own time does not block it.
 */
@Injectable()
export class FreeStarts {
  constructor(private readonly calendarView: CalendarViewFacade) {}

  /** The nearest to the asked `start` (local, YYYY-MM-DDTHH:mm), in the order of the day. */
  async around(
    location: Location,
    start: string,
    request: StartsRequest,
    ownStaffId: string | undefined,
    now: Date,
  ): Promise<string[]> {
    const [day, time] = start.split('T');
    const starts = await this.ofDay(location, day, request, ownStaffId, now);
    const distance = (other: string) =>
      Math.abs(minutes(other) - minutes(time));
    return [...starts]
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, HINT_STARTS)
      .sort();
  }

  private async ofDay(
    location: Location,
    day: string,
    request: StartsRequest,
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
      );
  }

  /** «Ближайшее свободное: 14:30, 16:00.» or that the day is full. */
  text(starts: readonly string[]): string {
    return starts.length
      ? `Ближайшее свободное: ${starts.join(', ')}.`
      : 'В этот день свободного времени нет.';
  }
}

function minutes(time: string): number {
  const [hours, rest] = time.split(':').map(Number);
  return hours * 60 + rest;
}
