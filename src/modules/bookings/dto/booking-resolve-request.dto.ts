import { ApiProperty } from '@nestjs/swagger';
import { PartySize } from '../../calendar/decorators/party-size.decorator.js';
import { StaffAssignments } from '../../calendar/decorators/staff-assignments.decorator.js';
import { StaffAssignmentDto } from '../../calendar/dto/staff-assignment.dto.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ServiceDurationDto } from '../../calendar/dto/service-duration.dto.js';
import { IsOptionalPhone } from '../../../shared/decorators/is-phone.decorator.js';
import { PromoCodeField } from '../decorators/promo-code-field.decorator.js';
import { MULTI_SERVICE_MAX_ITEMS } from '../../services/constants/multi-service.constants.js';

export class BookingResolveRequestDto {
  @StaffAssignments()
  staffAssignments?: StaffAssignmentDto[];

  @ApiProperty({
    type: String,
    required: false,
    description:
      'Local start time for a team preview. Does not reserve a slot.',
  })
  @IsOptional()
  @IsLocalDateTime()
  startAt?: string;

  @ApiProperty({
    type: String,
    required: false,
    description:
      'Explicit manual end time for the preview. Uses the same interval semantics as manual creation.',
  })
  @IsOptional()
  @IsLocalDateTime()
  endAt?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    required: false,
    description: 'Service ids being booked. Mutually exclusive with bundleId.',
  })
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
  })
  @IsOptional()
  @IsUUID()
  bundleId?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @PromoCodeField()
  promoCode?: string;

  /**
   * Phone of the guest: the brand client with it gets the discounts for new clients,
   * birthdays and the personal discount; an unknown phone is a new client.
   */
  @IsOptionalPhone()
  clientPhone?: string;

  @PartySize()
  partySize?: number;

  @ApiProperty({
    type: () => ServiceDurationDto,
    isArray: true,
    required: false,
    description:
      'Lengths of hourly services of serviceIds (docs/resources-rental-tech.md, 8.6), as durations of available-slots; staff prices and the preview are for that length. A service named twice, not in serviceIds or not hourly, or a length off the grid: 400 BOOKING_DURATION_INVALID',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MULTI_SERVICE_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ServiceDurationDto)
  durations?: ServiceDurationDto[];
}
