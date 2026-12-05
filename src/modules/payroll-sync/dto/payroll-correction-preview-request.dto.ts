import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Equals,
  IsEnum,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { SETTABLE_BOOKING_STATUSES } from '../../bookings/constants/settable-booking-statuses.js';
import type { SettableBookingStatus } from '../../bookings/constants/settable-booking-statuses.js';
import { PayrollPreviewBookingUpdateDto } from './payroll-preview-booking-update.dto.js';

/** A booking action to preview: exactly one of update, reschedule, status, cancel, delete. */
export class PayrollCorrectionPreviewRequestDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  bookingId: string;

  @ApiProperty({
    type: () => PayrollPreviewBookingUpdateDto,
    required: false,
    description: 'An edit: the body of PUT bookings/:id (payrollNote is not needed).',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PayrollPreviewBookingUpdateDto)
  update?: PayrollPreviewBookingUpdateDto;

  @ApiProperty({
    type: () => PayrollPreviewBookingUpdateDto,
    required: false,
    description:
      'A move (calendar drag, another start, end or staff): the body of PUT bookings/:id, the request staff use to move a visit. Previewed exactly as update.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PayrollPreviewBookingUpdateDto)
  reschedule?: PayrollPreviewBookingUpdateDto;

  @ApiProperty({
    enum: SETTABLE_BOOKING_STATUSES,
    required: false,
    description:
      'A status change: the status of PATCH bookings/:id/status. Cancelling is `cancel`.',
  })
  @IsOptional()
  @IsEnum(SETTABLE_BOOKING_STATUSES)
  status?: SettableBookingStatus;

  @ApiProperty({
    type: Boolean,
    enum: [true],
    required: false,
    description: 'Only true: POST bookings/:id/cancel.',
  })
  @IsOptional()
  @Equals(true)
  cancel?: true;

  @ApiProperty({
    type: Boolean,
    enum: [true],
    required: false,
    description: 'Only true: DELETE bookings/:id.',
  })
  @IsOptional()
  @Equals(true)
  delete?: true;
}
