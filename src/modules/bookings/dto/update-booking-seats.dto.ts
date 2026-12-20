import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ExpectedVersionField } from '../../../shared/decorators/expected-version-field.decorator.js';

export class UpdateBookingSeatsDto {
  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: 50,
    description:
      'Seats of the booking in its group session: up to seatsPerBooking of the service (400 BOOKING_PARTY_NOT_ALLOWED)',
  })
  @IsInt()
  @Min(1)
  @Max(50)
  seats: number;

  @ApiProperty({
    type: Boolean,
    required: false,
    default: false,
    description:
      'Over the seats of the session, confirmed by the person after 409 GROUP_SESSION_FULL',
  })
  @IsOptional()
  @IsBoolean()
  allowOverbook?: boolean;

  @ExpectedVersionField()
  expectedVersion: number;
}
