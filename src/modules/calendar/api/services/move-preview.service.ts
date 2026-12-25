import { Injectable } from '@nestjs/common';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { MovePreview } from '../../interfaces/move-preview.interface.js';
import { CalendarViewFacade } from '../calendar-view.facade.js';

/** What a move of a booking would do, before it: does it fit and does the client hear about it. */
@Injectable()
export class MovePreviewService {
  constructor(
    private readonly calendar: CalendarViewFacade,
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly clientNotifications: ClientNotificationsFacade,
  ) {}

  /** Fails as the move itself would on someone who may not do it or a master who does not perform the service. */
  async preview(
    locationId: string,
    bookingId: string,
    move: { startAt: string; staffId?: string },
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<MovePreview> {
    const booking = await this.bookings.findByIdInLocation(
      locationId,
      bookingId,
    );
    const ownStaffId = await this.access.assertManageParticipant(
      token,
      booking,
    );
    const moved = await this.bookings.draftUpdate(booking, move);
    const [day, time] = [move.startAt.slice(0, 10), move.startAt.slice(11, 16)];
    const [days, known] = await Promise.all([
      this.calendar.getManualAvailableSlots(
        locationId,
        { bookingId, staffId: move.staffId, from: day, to: day },
        ownStaffId,
      ),
      this.clientNotifications.knownBooking(bookingId),
    ]);
    const notice = await this.clientNotifications.expectedNotice(
      known,
      moved,
      now,
    );
    return {
      // The slots of the cabinet also hold the hours of today that have passed.
      available:
        moved.startAt > now &&
        days.some(
          ({ date, slots }) =>
            date === day && slots.some((slot) => slot.time === time),
        ),
      notifiesClient: notice !== null,
    };
  }
}
