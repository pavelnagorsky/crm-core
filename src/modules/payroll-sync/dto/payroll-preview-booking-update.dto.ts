import { OmitType } from '@nestjs/swagger';
import { UpdateBookingDto } from '../../bookings/dto/update-booking.dto.js';

/** The body of PUT bookings/:id without the note: the note does not change the commission. */
export class PayrollPreviewBookingUpdateDto extends OmitType(UpdateBookingDto, [
  'payrollNote',
] as const) {}
