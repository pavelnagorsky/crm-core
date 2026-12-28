import { Injectable } from '@nestjs/common';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { GroupWaitlistFacade } from '../../group-sessions/group-waitlist.facade.js';
import { MailingAvailabilityFacade } from '../../mailings/availability/mailing-availability.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { ClientBookingResponseDto } from '../dto/client-booking-response.dto.js';
import { ClientBookingMailings } from '../interfaces/client-booking-mailings.interface.js';
import { ClientBookingReviewContext } from '../interfaces/client-booking-review-context.interface.js';
import { BookingPageLinksService } from './booking-page-links.service.js';
import { ClientBookingChannelService } from './client-booking-channel.service.js';

type BookingSettings = Awaited<ReturnType<LocationService['getBookingSettings']>>;

/**
 * The guest booking screen (the screen after booking, «Ваша запись», the answer to a move): one
 * answer for all three, built from the booking and what its location, channel, abonements and
 * SMS say now.
 */
@Injectable()
export class ClientBookingViewService {
  constructor(
    private readonly locations: LocationService,
    private readonly reviews: ReviewsFacade,
    private readonly loyalty: LoyaltyFacade,
    private readonly notifications: ClientNotificationsFacade,
    private readonly channels: ClientBookingChannelService,
    private readonly links: BookingPageLinksService,
    private readonly clients: ClientsService,
    private readonly mailingAvailability: MailingAvailabilityFacade,
    private readonly waitlist: GroupWaitlistFacade,
  ) {}

  async build(
    booking: BookingWithItems,
    now = new Date(),
  ): Promise<ClientBookingResponseDto> {
    const settings = await this.locations.getBookingSettings(booking.locationId);
    const accountIds = booking.items.flatMap((item) =>
      item.abonementAccountId ? [item.abonementAccountId] : [],
    );
    const [review, reserve, channel, guestPageSlug, sms, shortUrl, mailings, inWaitlistSession] = await Promise.all([
      this.reviewContext(booking, settings),
      accountIds.length > 0
        ? this.loyalty.abonementReserve(accountIds)
        : { byCounter: new Map<string, number>() },
      this.channels.resolve(booking, settings.bookingVisibility),
      this.links.brandPageSlug(settings.brandId),
      this.notifications.bookingSmsOutlook(booking.id),
      this.notifications.shortLink(booking.id),
      this.mailings(booking.clientId, now),
      this.inWaitlistSession(booking),
    ]);
    return ClientBookingResponseDto.fromBooking(booking, {
      policy: settings,
      review,
      heldVisits: reserve.byCounter,
      channel,
      guestPageSlug,
      sms,
      shortUrl,
      mailings,
      inWaitlistSession,
      now,
    });
  }

  private async mailings(
    clientId: string | null,
    now: Date,
  ): Promise<ClientBookingMailings | null> {
    if (!clientId) return null;
    const state = await this.clients.mailingsState(clientId);
    if (!state) return null;
    return {
      available: await this.mailingAvailability.available(state.brandId, now),
      optedOut: state.optedOut,
    };
  }

  private async reviewContext(
    booking: BookingWithItems,
    settings: BookingSettings,
  ): Promise<ClientBookingReviewContext> {
    const state = await this.reviews.getBookingReviewState(
      booking,
      settings.reviewsEnabled,
    );
    const links = {
      google: settings.googleReviewUrl,
      yandex: settings.yandexReviewUrl,
    };
    return {
      ...state,
      // Sent with the form so the thank-you step needs no extra request; the UI shows them after the review.
      reviewLinks:
        (state.canReview || state.review) && (links.google || links.yandex)
          ? links
          : null,
    };
  }

  private async inWaitlistSession(booking: BookingWithItems): Promise<boolean> {
    if (!booking.fromWaitlist || booking.groupSessionId === null) return false;
    const sessionId = await this.waitlist.enrolledSessionId(booking.id);
    return sessionId === booking.groupSessionId;
  }
}
