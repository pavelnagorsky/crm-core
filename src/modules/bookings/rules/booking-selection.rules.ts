import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingSelectionRequest } from '../interfaces/booking-selection-request.interface.js';

/** A group session brings its service, staff member and time: nothing of them comes with it. */
export function assertSessionSelection(
  dto: BookingSelectionRequest,
  serviceId: string,
): void {
  const items = dto.items ?? [];
  const foreign =
    dto.bundleId ||
    dto.serviceId ||
    dto.serviceIds?.length ||
    dto.durations?.length ||
    dto.staffId ||
    dto.staffAssignments?.length ||
    dto.isCustomTime ||
    items.length > 1 ||
    items.some(
      (item) =>
        item.serviceId !== serviceId ||
        item.staffId ||
        item.durationMinutes !== undefined ||
        (item.people ?? 1) !== 1,
    );
  if (foreign)
    throw new AppException(
      ErrorCode.BOOKING_SELECTION_CONFLICT,
      HttpStatus.BAD_REQUEST,
    );
}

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
