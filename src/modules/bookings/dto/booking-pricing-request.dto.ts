import { ApiProperty } from '@nestjs/swagger';
import { PartySize } from '../../calendar/decorators/party-size.decorator.js';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { IsOptionalPhone } from '../../../shared/decorators/is-phone.decorator.js';
import { StaffAssignments } from '../../calendar/decorators/staff-assignments.decorator.js';
import { StaffAssignmentDto } from '../../calendar/dto/staff-assignment.dto.js';
import { ServiceDurationDto } from '../../calendar/dto/service-duration.dto.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';
import { MULTI_SERVICE_MAX_ITEMS } from '../../services/constants/multi-service.constants.js';
import { ManualBookingItemDto } from './manual-booking-item.dto.js';
import { GroupSessionIdField } from '../decorators/group-session-id.decorator.js';
import { PromoCodeField } from '../decorators/promo-code-field.decorator.js';
import { ManualBookingProductDto } from './manual-booking-product.dto.js';
import { BOOKING_MAX_LINES } from '../../calendar/constants/party.constants.js';

export class BookingPricingRequestDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    deprecated: true,
  })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiProperty({ type: String, format: 'uuid', isArray: true, required: false })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MULTI_SERVICE_MAX_ITEMS)
  @IsUUID(undefined, { each: true })
  serviceIds?: string[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'Bundle of the visit. Alone, or in the cabinet with bookingId together with items: the items are then the services added to the bundle visit (outside the bundle, after it), as PUT bookings/:id addItems. Otherwise bundleId with services is 400 BOOKING_SELECTION_CONFLICT.',
  })
  @IsOptional()
  @IsUUID()
  bundleId?: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'Staff member the services are priced with. A service line without one is priced with the staff member creation would assign (items[].staffId of the response).',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @StaffAssignments()
  staffAssignments?: StaffAssignmentDto[];

  @ApiProperty({
    type: () => ServiceDurationDto,
    isArray: true,
    required: false,
    description:
      'Lengths of hourly services of serviceIds (docs/resources-rental-tech.md, 8.6), as durations of available-slots; the price is for that length. With items use items[].durationMinutes instead (400 BOOKING_SELECTION_CONFLICT). A service named twice, not in serviceIds or not hourly, or a length off the grid: 400 BOOKING_DURATION_INVALID',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MULTI_SERVICE_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ServiceDurationDto)
  durations?: ServiceDurationDto[];

  @ApiProperty({
    type: String,
    required: false,
    example: '2026-09-20T17:00:00',
    description:
      'Visit start: local datetime in the location timezone, no offset, like startAt of booking creation. Surcharges apply by it; without it the preview has no surcharges.',
  })
  @IsOptional()
  @IsLocalDateTime()
  startAt?: string;

  @ApiProperty({
    type: Boolean,
    required: false,
    default: false,
    description:
      'Cabinet booking dialog: the visit has custom time, as isCustomTime of manual creation. A service line without a staff member then goes to the staff member creation would assign with custom time (busy staff allowed, free ones first).',
  })
  @IsOptional()
  @IsBoolean()
  isCustomTime?: boolean;

  @ApiProperty({
    type: String,
    example: '2026-09-20T18:30:00',
    required: false,
    description:
      'With isCustomTime: the custom end, local datetime like endAt of manual creation. Ignored otherwise.',
  })
  @IsOptional()
  @IsLocalDateTime()
  endAt?: string;

  @ApiProperty({
    type: () => ManualBookingItemDto,
    isArray: true,
    required: false,
  })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(BOOKING_MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => ManualBookingItemDto)
  items?: ManualBookingItemDto[];

  @ApiProperty({
    type: () => ManualBookingProductDto,
    isArray: true,
    required: false,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ManualBookingProductDto)
  products?: ManualBookingProductDto[];

  @PromoCodeField()
  promoCode?: string;

  @ApiProperty({
    type: String,
    example: '+375292332000',
    required: false,
    description:
      'Phone of the guest, as booking creation takes it: the brand client with it gets the discounts for new clients, birthdays and the personal discount. An unknown phone is a new client.',
  })
  @IsOptionalPhone()
  clientPhone?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'Cabinet only (a token that may book in the location): the client of the booking dialog.',
  })
  @IsOptional()
  @IsUUID()
  clientId?: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'Cabinet only (a token that may book in the location): the booking being edited. Its own use of promotions does not count toward their limits, and only bookings made before it make the client returning. An item without promotion takes the stored pick (discountChoice) of the booking item at the same position with the same service; a picked promotion that no longer applies gives the best discount, no 409. serviceTotal of the response is the total to send as expectedTotal of PUT bookings/:id with pricing RECALCULATE. 404 when it is not a booking of the location.',
  })
  @IsOptional()
  @IsUUID()
  bookingId?: string | null;

  @PartySize()
  partySize?: number;

  @GroupSessionIdField()
  groupSessionId?: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    required: false,
    description:
      'Per line in the services order, as in POST bookings: the staff member shown with the slot (available-slots staffIds). Lines without a named staff member take this one first when free, as creation does, so a company of several people gets the price the booking gets.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(BOOKING_MAX_LINES)
  @IsUUID(undefined, { each: true })
  preferredStaffIds?: string[];
}
