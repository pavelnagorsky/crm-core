import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { BookingClientTokenService } from '../../../shared/booking-client-token/booking-client-token.service.js';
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
  ) {}

  /** A new booking: "waiting for confirmation" for a request, "you are booked" for a confirmed one. */
  async queueCreated(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
  ): Promise<void> {
    if (!booking.clientEmail) return;
    const Notification =
      booking.status === BookingStatus.PENDING
        ? BookingPendingNotification
        : booking.status === BookingStatus.CONFIRMED
          ? BookingConfirmedNotification
          : null;
    if (!Notification) return;
    const { timezone } = await this.locations.profile(booking.locationId);
    await this.notifications.enqueue(
      new Notification(
        bookingEmailData(booking, booking.clientEmail, timezone),
        this.manageLink(booking.id),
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
    const { timezone, currency } = await this.locations.profile(
      booking.locationId,
    );
    await this.notifications.enqueue(
      new BookingStatusChangedNotification(
        bookingEmailData(booking, booking.clientEmail, timezone),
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
          manageLink:
            status === 'CANCELLED' ? null : this.manageLink(booking.id),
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
    const { timezone } = await this.locations.profile(booking.locationId);
    await this.notifications.enqueue(
      new ReviewRequestNotification(
        bookingEmailData(booking, booking.clientEmail, timezone),
        this.manageLink(booking.id),
      ),
      tx,
    );
  }

  private manageLink(bookingId: string): string {
    return this.tokens.managementUrl(
      this.tokens.generateClientToken(bookingId),
    );
  }
}
