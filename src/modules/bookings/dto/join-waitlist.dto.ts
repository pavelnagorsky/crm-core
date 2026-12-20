import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidateNested,
} from 'class-validator';
import { IsPhone } from '../../../shared/decorators/is-phone.decorator.js';
import { PlainObjectOrUndefined } from '../../../shared/transforms/plain-object-or-undefined.transform.js';
import { TrafficTouchDto } from '../../booking-traffic/dto/traffic-touch.dto.js';
import { PUBLIC_SEATS_MAX } from '../../calendar/constants/party.constants.js';
import { AtMostOneBookingChannelConstraint } from '../decorators/at-most-one-booking-channel.constraint.js';

/** A guest joins the waitlist of a full group session (docs/group-sessions-api.md, «Лист ожидания»). */
export class JoinWaitlistDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description:
      'One key per attempt: a retry with the same key answers with the entry it made',
  })
  @IsUUID()
  idempotencyKey: string;

  @ApiProperty({ type: String, maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName: string;

  @ApiProperty({ type: String, maxLength: 100, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string;

  @ApiProperty({ type: String })
  @IsPhone()
  phone: string;

  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: PUBLIC_SEATS_MAX,
    description:
      'People booked only together: up to seatsPerBooking of the service (400 WAITLIST_SEATS_TOO_MANY)',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PUBLIC_SEATS_MAX)
  seats: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'Join without the SMS code: the guest is booked as a request (PENDING). Ignored for a verified phone',
  })
  @IsOptional()
  @IsUUID()
  phoneVerificationId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @Validate(AtMostOneBookingChannelConstraint)
  @IsOptional()
  @IsUUID()
  bookingPageId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  bookingWidgetId?: string;

  @ApiProperty({
    type: () => TrafficTouchDto,
    required: false,
    description:
      "The visitor's last non-direct touch, as for a booking; the booking from the waitlist gets its source",
  })
  @PlainObjectOrUndefined()
  @IsOptional()
  @ValidateNested()
  @Type(() => TrafficTouchDto)
  traffic?: TrafficTouchDto;
}
