import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import {
  JsonObjectArray,
  JSON_OBJECT_ARRAY_MAX_LENGTH,
} from '../../../shared/transforms/json-object-array.transform.js';
import { MULTI_SERVICE_MAX_ITEMS } from '../../services/constants/multi-service.constants.js';
import { BOOKING_MAX_LINES } from '../constants/party.constants.js';
import { BookingItemStaffAssignmentDto } from '../../bookings/dto/booking-item-staff-assignment.dto.js';
import { IsDateRangeValid } from '../../staff/decorators/is-date-range-valid.decorator.js';
import { AvailableSlotsRequestDto } from './available-slots-request.dto.js';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { KeyedMinutes } from '../decorators/keyed-minutes.decorator.js';
import { ItemDurationDto } from './item-duration.dto.js';

@IsDateRangeValid()
export class ManualAvailableSlotsRequestDto extends AvailableSlotsRequestDto {
  @ApiProperty({
    type: String,
    required: false,
    maxLength: JSON_OBJECT_ARRAY_MAX_LENGTH,
    description:
      'URL-encoded JSON array of { bookingItemId: UUID, staffId: UUID }, maximum 10 unique items. Requires bookingId. Omitted items keep their staff. Cannot be combined with staffId or service-level staffAssignments.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(BOOKING_MAX_LINES)
  @ArrayUnique((item: BookingItemStaffAssignmentDto) => item?.bookingItemId)
  @ValidateNested({ each: true })
  @JsonObjectArray(BookingItemStaffAssignmentDto, BOOKING_MAX_LINES)
  itemStaffAssignments?: BookingItemStaffAssignmentDto[];

  @ApiProperty({
    type: String,
    example: '2026-10-01',
    description:
      'Start date (inclusive) YYYY-MM-DD. Dates before today in the business timezone are ignored.',
  })
  @IsDateString()
  from: string;

  @ApiProperty({
    type: String,
    example: '2026-10-31',
    description:
      'End date (inclusive) YYYY-MM-DD. The inclusive span cannot exceed 62 days.',
  })
  @IsDateString()
  to: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'Booking being edited. Uses its saved services, staff and intervals instead of the current catalog; its own items do not block the move.',
  })
  @IsOptional()
  @IsUUID()
  bookingId?: string;

  @ApiProperty({
    type: String,
    isArray: true,
    required: false,
    description:
      'With bookingId: services the edit adds (PUT bookings/:id addItems), performed by the master of the visit or by staffId. Each one is a new stage after the last one (docs/booking-stages-api.md).',
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @ArrayMaxSize(MULTI_SERVICE_MAX_ITEMS)
  @IsUUID(undefined, { each: true })
  addServiceIds?: string[];

  @ApiProperty({
    type: String,
    isArray: true,
    required: false,
    description:
      'With bookingId: saved items the edit removes (PUT bookings/:id removeItemIds). The stages close up, empty ones go.',
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @ArrayMaxSize(BOOKING_MAX_LINES)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  removeItemIds?: string[];

  @KeyedMinutes(
    ItemDurationDto,
    'itemId',
    'With bookingId: new lengths of saved hourly lines, itemId:minutes separated by commas, as PUT bookings/:id items[].durationMinutes (the lines after them move by the difference). Lengths of added services go in durations. An item named twice, unknown or not hourly, or a length that is not a multiple of 5 up to 1440: 400 BOOKING_DURATION_INVALID',
  )
  itemDurations?: ItemDurationDto[];
}
