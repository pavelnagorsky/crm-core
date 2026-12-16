import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PublicBookingPageMovedDto } from '../dto/public-booking-page-moved.dto.js';

/**
 * A former address of a page (docs/booking-network-api.md, 4.6): 404 for any client that does not
 * know moves, with the current path for the site to redirect to.
 */
export function bookingPageMoved(path: string): AppException {
  const payload: PublicBookingPageMovedDto = { path };
  return new AppException(ErrorCode.BOOKING_PAGE_MOVED, HttpStatus.NOT_FOUND, payload);
}
