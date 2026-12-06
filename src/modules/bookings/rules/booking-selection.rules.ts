import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingSelectionRequest } from '../interfaces/booking-selection-request.interface.js';

/** A bundle is booked on its own: no services or items next to it. */
export function assertSingleSelectionKind(dto: BookingSelectionRequest): void {
  if (
    dto.bundleId &&
    (dto.serviceIds?.length || dto.serviceId || dto.items?.length)
  ) {
    throw new AppException(
      ErrorCode.BOOKING_SELECTION_CONFLICT,
      HttpStatus.BAD_REQUEST,
    );
  }
}
