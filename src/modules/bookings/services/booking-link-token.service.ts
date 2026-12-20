import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { bookingCalendarFile } from '../rules/booking-calendar.rules.js';
import { clientAccessExpiresAt } from '../rules/booking-client.rules.js';
import { groupLinesForText } from '../rules/booking-lines-text.rules.js';
import { clientVisitEnd } from '../rules/client-visit-time.rules.js';
import { withHourly } from '../utils/booking-item-hourly.js';
import { BookingReadService } from './read/booking-read.service.js';
import { BookingClientTokenService } from './booking-client-token.service.js';

const SHORT_LINK_CODE = /^[0-9A-Za-z]{7}$/;

/** Short link from an SMS (`/v/<code>`) -> a fresh management token or the calendar file of the booking. */
@Injectable()
export class BookingLinkTokenService {
  constructor(
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly bookings: BookingReadService,
    private readonly tokens: BookingClientTokenService,
    private readonly locations: LocationService,
  ) {}

  async resolveToken(code: string): Promise<string> {
    const booking = await this.findByCode(code);
    return this.tokens.generateClientToken(booking.id);
  }

  /** The booking as an iCalendar file, for «Добавить в календарь». */
  async calendarFile(code: string, now = new Date()): Promise<string> {
    const booking = await this.findByCode(code);
    const [profile, url] = await Promise.all([
      this.locations.findPublicProfile(booking.locationId),
      this.clientNotifications.shortLink(booking.id),
    ]);
    const address = [profile.city, profile.addressLine]
      .filter(Boolean)
      .join(', ');
    return bookingCalendarFile(
      {
        bookingId: booking.id,
        startAt: booking.startAt,
        endAt: clientVisitEnd(booking),
        updatedAt: booking.updatedAt,
        cancelled: booking.status === BookingStatus.CANCELLED,
        salon: profile.brand.name,
        services: groupLinesForText(
          booking.items.map(withHourly),
          locationTerms(profile).resource,
        ),
        address: address || null,
        phone: profile.phone,
        url,
      },
      now,
    );
  }

  /** The booking of a short link while the guest may open it; 404 otherwise. */
  private async findByCode(code: string): Promise<BookingWithItems> {
    const bookingId = SHORT_LINK_CODE.test(code)
      ? await this.clientNotifications.resolveShortLink(code)
      : null;
    if (!bookingId) throw this.notFound();
    try {
      // Deleted bookings and inactive locations are not found.
      const booking = await this.bookings.findById(bookingId);
      // The token would be refused anyway.
      if (clientAccessExpiresAt(booking).getTime() <= Date.now())
        throw this.notFound();
      return booking;
    } catch (error) {
      if (error instanceof NotFoundException) throw this.notFound();
      throw error;
    }
  }

  private notFound(): AppException {
    return new AppException(
      ErrorCode.BOOKING_LINK_NOT_FOUND,
      HttpStatus.NOT_FOUND,
    );
  }
}
