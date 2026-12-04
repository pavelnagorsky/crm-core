import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { clientAccessExpiresAt } from '../rules/booking-client.rules.js';
import { BookingReadService } from './read/booking-read.service.js';
import { BookingClientTokenService } from '../../../shared/booking-client-token/booking-client-token.service.js';

const SHORT_LINK_CODE = /^[0-9A-Za-z]{7}$/;

/** Short link from an SMS (`/v/<code>`) -> a fresh management token of the booking. */
@Injectable()
export class BookingLinkTokenService {
  constructor(
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly bookings: BookingReadService,
    private readonly tokens: BookingClientTokenService,
  ) {}

  async resolveToken(code: string): Promise<string> {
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
      return this.tokens.generateClientToken(booking.id);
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
