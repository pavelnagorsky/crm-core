import { ExpectedVersionField } from '../../../shared/decorators/expected-version-field.decorator.js';
import { AddOrderItemsDto } from '../../orders/dto/add-order-items.dto.js';
import { CancelBookingDto } from './cancel-booking.dto.js';
import { UpdateBookingStatusDto } from './update-booking-status.dto.js';
import { UpdateBookingDto } from './update-booking.dto.js';

/**
 * Requests of the cabinet that change one booking carry the version the screen showed. The client
 * link and the bulk actions use the plain DTOs: they decide by the current state of the booking.
 */
export class StaffUpdateBookingDto extends UpdateBookingDto {
  @ExpectedVersionField()
  expectedVersion: number;
}

export class StaffUpdateBookingStatusDto extends UpdateBookingStatusDto {
  @ExpectedVersionField()
  expectedVersion: number;
}

export class StaffCancelBookingDto extends CancelBookingDto {
  @ExpectedVersionField()
  expectedVersion: number;
}

export class StaffAddBookingItemsDto extends AddOrderItemsDto {
  @ExpectedVersionField()
  expectedVersion: number;
}
