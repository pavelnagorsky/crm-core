import { ApiProperty } from '@nestjs/swagger';
import { BOOKING_MAX_LINES } from '../../calendar/constants/party.constants.js';
import { PartySize } from '../../calendar/decorators/party-size.decorator.js';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Validate,
  ValidateNested,
} from 'class-validator';
import { IsPrice } from '../../../shared/decorators/is-price.decorator.js';
import { TrafficTouchDto } from '../../booking-traffic/dto/traffic-touch.dto.js';
import { PlainObjectOrUndefined } from '../../../shared/transforms/plain-object-or-undefined.transform.js';
import { AtMostOneBookingChannelConstraint } from '../decorators/at-most-one-booking-channel.constraint.js';
import { PAGE_CODE_LENGTH } from '../../client-bot/constants/client-bot.constants.js';
import { MULTI_SERVICE_MAX_ITEMS } from '../../services/constants/multi-service.constants.js';
import { CreateBookingDto } from './create-booking.dto.js';
import { PublicBookingItemDto } from './public-booking-item.dto.js';

/** An online booking from the public booking page or a site widget. */
export class PublicCreateBookingDto extends CreateBookingDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description:
      'One key per booking attempt: the same key on a retry of the same request returns the booking it made; the same key with another body is 409 BOOKING_IDEMPOTENCY_CONFLICT. Generate a new key after a success or when the request changes',
  })
  @IsUUID()
  idempotencyKey: string;

  @IsPrice()
  expectedTotal: string;

  @ApiProperty({
    type: () => PublicBookingItemDto,
    isArray: true,
    required: false,
    description:
      'The services with the guest abonement choice and the length of an hourly one, instead of serviceIds (staffId and staffAssignments stay as they are). partySize lays them out as it does serviceIds: every line of a service takes its item. Not with bundleId (400 BOOKING_SELECTION_CONFLICT)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MULTI_SERVICE_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => PublicBookingItemDto)
  items?: PublicBookingItemDto[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    required: false,
    description:
      'Staff member the guest saw with the slot, per selected item in the same order (available-slots staffIds). Used only for "any staff" items: the member is taken first when still free, otherwise the location rule picks and expectedTotal catches a changed price.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(BOOKING_MAX_LINES)
  @IsUUID(undefined, { each: true })
  preferredStaffIds?: string[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'Published booking page that produced this booking',
  })
  @Validate(AtMostOneBookingChannelConstraint)
  @IsOptional()
  @IsUUID()
  bookingPageId?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'Published booking widget that produced this booking',
  })
  @IsOptional()
  @IsUUID()
  bookingWidgetId?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'Send the booking as a request without the SMS code (PENDING). Ignored for a verified phone. Not part of the idempotency key.',
  })
  @IsOptional()
  @IsUUID()
  phoneVerificationId?: string;

  @ApiProperty({
    type: () => TrafficTouchDto,
    required: false,
    description:
      "The visitor's last non-direct touch, sent raw. The backend sets the booking's traffic source from it (DIRECT without it). Bad values are dropped, never rejected. Not part of the idempotency key: a retry may resend it changed.",
  })
  @PlainObjectOrUndefined()
  @IsOptional()
  @ValidateNested()
  @Type(() => TrafficTouchDto)
  traffic?: TrafficTouchDto;

  @ApiProperty({
    type: String,
    maxLength: PAGE_CODE_LENGTH,
    required: false,
    description:
      'The code `chat` of the address the page was opened with from the Telegram bot of the business: the booking comes back to that chat. Works once, 24 hours; a wrong one is ignored. Not part of the idempotency key.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(PAGE_CODE_LENGTH)
  botChatCode?: string;

  @PartySize()
  partySize?: number;
}
