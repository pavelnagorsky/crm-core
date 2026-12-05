import { Injectable } from '@nestjs/common';
import { BookingClientNotice } from '@prisma/client';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { BookingNoticeState } from '../../../client-notifications/interfaces/booking-notice-state.interface.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { servicesTotal } from '../../rules/booking-services-total.rules.js';

/**
 * The notice to the client a booking card and a staff write show (`clientNotice`). Client
 * notifications own it and write it when they handle the booking event, after the answer, so a
 * write answers with the notice it is expected to leave.
 */
@Injectable()
export class BookingClientNoticeReadService {
  constructor(
    private readonly clientNotifications: ClientNotificationsFacade,
  ) {}

  forBooking(bookingId: string): Promise<BookingClientNotice | null> {
    return this.clientNotifications.pendingNotice(bookingId);
  }

  forBookings(
    bookings: readonly Pick<BookingWithItems, 'id'>[],
  ): Promise<Map<string, BookingClientNotice>> {
    return this.clientNotifications.pendingNotices(
      bookings.map((booking) => booking.id),
    );
  }

  /** After staff created the booking. */
  afterCreate(booking: BookingWithItems): Promise<BookingNoticeState | null> {
    return this.clientNotifications.expectedNoticeOnCreate(booking);
  }

  /** After a staff edit of `before` into `after`; `pending` is `forBooking` read before the edit. */
  afterEdit(
    pending: BookingClientNotice | null,
    before: BookingWithItems,
    after: BookingWithItems,
  ): Promise<BookingNoticeState | null> {
    return this.clientNotifications.expectedNoticeAfterEdit(
      pending,
      {
        status: before.status,
        startAt: before.startAt,
        servicesTotal: servicesTotal(before.items),
      },
      after,
    );
  }
}
