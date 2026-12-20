import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsUUID, ValidateIf } from 'class-validator';
import { IsPrice } from '../../../shared/decorators/is-price.decorator.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';

export class RescheduleClientBookingDto {
  @ApiProperty({
    type: String,
    example: '2026-10-27T10:00:00',
    required: false,
    description:
      'New start in the location timezone. Services, staff, custom prices and durations are preserved; the price is recalculated for this time. Required unless groupSessionId is set',
  })
  @ValidateIf((dto: RescheduleClientBookingDto) => !dto.groupSessionId)
  @IsLocalDateTime()
  @IsDateString({ strict: true })
  startAt?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'A booking in a group session moves to this session of the same service (public/bookings/me/group-sessions) with all its seats; startAt is not read',
  })
  @IsOptional()
  @IsUUID()
  groupSessionId?: string;

  /** The price of the chosen slot or session; a higher one now is 409 PRICE_CHANGED. */
  @IsPrice()
  expectedTotal: string;
}
