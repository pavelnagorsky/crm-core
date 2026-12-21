import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { canClientManageBooking } from '../../bookings/rules/booking-client.rules.js';
import { BookingClientTokenService } from '../../bookings/services/booking-client-token.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { BookingConfirmedNotification } from '../../notifications/messages/booking-confirmed.notification.js';
import { BookingPendingNotification } from '../../notifications/messages/booking-pending.notification.js';
import {
  BookingStatusChangedNotification,
  BookingStatusChangedStatus,
} from '../../notifications/messages/booking-status-changed.notification.js';
import { ReviewRequestNotification } from '../../notifications/messages/review-request.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { BookingStatusEmailDetails } from '../interfaces/booking-status-email-details.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import {
  bookingEmailData,
  bookingPriceChange,
} from '../rules/booking-email.rules.js';
import { SmsLocationService } from './sms-location.service.js';

const CANCELLED_STATUSES: readonly BookingStatusChangedStatus[] = [
  'CANCELLED',
  'CANCELLED_BY_CLIENT',
  'SESSION_CANCELLED',
];

/**
 * Client emails about a booking, queued in the transaction that handles the event. Each needs
 * the client's address; the texts follow the booking as it is now.
 */
@Injectable()
export class BookingEmailService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly tokens: BookingClientTokenService,
    private readonly locations: SmsLocationService,
    private readonly locationSettings: LocationService,
  ) {}

  /** A new booking: "waiting for confirmation" for a request, "you are booked" for a confirmed one. */
  async queueCreated(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
  ): Promise<void> {
    if (!booking.clientEmail) return;
    if (
      booking.status !== BookingStatus.PENDING &&
      booking.status !== BookingStatus.CONFIRMED
    )
      return;
    const { timezone, terms } = await this.locations.profile(
      booking.locationId,
      tx,
    );
    const data = bookingEmailData(
      booking,
      booking.clientEmail,
      timezone,
      terms,
    );
    const link = this.manageLink(booking.id);
    await this.notifications.enqueue(
      booking.status === BookingStatus.PENDING
        ? new BookingPendingNotification(data, link)
        : new BookingConfirmedNotification(
            data,
            link,
            await this.canChange(booking, tx),
          ),
      tx,
    );
  }

  /** A confirmed request, a move or a cancellation. */
  async queueStatus(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
    status: BookingStatusChangedStatus,
    details: BookingStatusEmailDetails = {},
  ): Promise<void> {
    if (!booking.clientEmail) return;
    const cancelled = CANCELLED_STATUSES.includes(status);
    const { timezone, currency, terms } = await this.locations.profile(
      booking.locationId,
      tx,
    );
    await this.notifications.enqueue(
      new BookingStatusChangedNotification(
        bookingEmailData(booking, booking.clientEmail, timezone, terms),
        status,
        {
          cancellationReason: details.cancellationReason,
          previousStartAt: details.previousStartAt,
          priceChange: bookingPriceChange(
            booking.items,
            details.previousServicesTotal ?? null,
            currency,
          ),
          // A cancelled booking has nothing left to manage.
          manageLink: cancelled ? null : this.manageLink(booking.id),
          canChange: !cancelled && (await this.canChange(booking, tx)),
        },
      ),
      tx,
    );
  }

  /** Asks the client of a completed visit for a review. */
  async queueReviewRequest(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
  ): Promise<void> {
    if (!booking.clientEmail) return;
    const { timezone, terms } = await this.locations.profile(
      booking.locationId,
      tx,
    );
    await this.notifications.enqueue(
      new ReviewRequestNotification(
        bookingEmailData(booking, booking.clientEmail, timezone, terms),
        this.manageLink(booking.id),
      ),
      tx,
    );
  }

  /** The guest may move and cancel online when the email goes: the button and hint follow it. */
  private async canChange(
    booking: NoticeBooking,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    return canClientManageBooking(
      booking,
      await this.locationSettings.getBookingSettings(booking.locationId, tx),
    );
  }

  private manageLink(bookingId: string): string {
    return this.tokens.managementUrl(
      this.tokens.generateClientToken(bookingId),
    );
  }
}
