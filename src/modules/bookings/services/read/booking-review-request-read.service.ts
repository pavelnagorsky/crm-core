import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { NotificationsService } from '../../../notifications/services/notifications.service.js';
import { ReviewsFacade } from '../../../reviews/reviews.facade.js';
import { BookingReviewRequest } from '../../interfaces/booking-review-request.interface.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { clientAccessExpiresAt } from '../../rules/booking-client.rules.js';

/** What the card of one visit shows about asking the client for a review. */
@Injectable()
export class BookingReviewRequestReadService {
  constructor(
    private readonly locations: LocationService,
    private readonly reviews: ReviewsFacade,
    private readonly notifications: NotificationsService,
    private readonly clientNotifications: ClientNotificationsFacade,
  ) {}

  /**
   * Null when there is nothing to ask for: reviews are off in the location, the visit is not
   * completed or is deleted, the client already left a review, or the client link expired.
   */
  async find(
    booking: BookingWithItems,
    now = new Date(),
  ): Promise<BookingReviewRequest | null> {
    if (booking.status !== BookingStatus.COMPLETED || booking.deletedAt)
      return null;
    const linkExpiresAt = clientAccessExpiresAt(booking);
    if (linkExpiresAt <= now) return null;
    const [settings, reviewed] = await Promise.all([
      this.locations.getBookingSettings(booking.locationId),
      this.reviews.findReviewedBookingIds([booking.id]),
    ]);
    if (!settings.reviewsEnabled || reviewed.has(booking.id)) return null;
    const [email, sms] = await Promise.all([
      this.notifications.latestReviewRequest(booking.id),
      this.clientNotifications.latestReviewRequestSms(booking.id),
    ]);
    return { linkExpiresAt, email, sms };
  }
}
