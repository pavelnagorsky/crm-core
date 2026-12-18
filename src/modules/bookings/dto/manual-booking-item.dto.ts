import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MULTI_SERVICE_MAX_ITEMS } from '../../services/constants/multi-service.constants.js';
import { IsOptionalPrice } from '../../../shared/decorators/is-price.decorator.js';
import { PromotionChoiceDto } from '../../pricing/dto/promotion-choice.dto.js';
import { AbonementChoiceDto } from './abonement-choice.dto.js';

export class ManualBookingItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({
    type: Number,
    minimum: 0,
    required: false,
    description:
      'Stage of the line (docs/booking-stages-api.md): lines of one stage start together and need different staff, the next stage starts when the longest line ends. Stages go 0, 1, 2 without gaps, else 400 BOOKING_STAGES_INVALID. Required in POST bookings/manual (400 BOOKING_STAGES_INVALID without it); missing in POST pricing: the lines follow each other. In POST pricing with bundleId and bookingId the items follow the bundle, a new stage each, and this value is not read',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MULTI_SERVICE_MAX_ITEMS - 1)
  stage?: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiProperty({
    type: Number,
    required: false,
    minimum: 5,
    maximum: 1440,
    description:
      'Length of an hourly line (docs/resources-rental-tech.md, 8.6): in the cabinet any multiple of 5, online on the service grid. Missing: the default length of the service. Another length of a fixed service: 400 BOOKING_DURATION_INVALID. With isCustomTime an hourly line takes the length of its interval instead',
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(1440)
  durationMinutes?: number;

  @ApiProperty({
    type: Number,
    required: false,
    minimum: 1,
    maximum: 50,
    description:
      'Guests on a resource line (docs/resources-rental-tech.md, 6): 1..Service.peopleMax, else 400 BOOKING_PEOPLE_INVALID; more than 1 on a service without guests is 400 too. Missing: 1. Free time does not depend on it, the price does',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  people?: number;

  @ApiProperty({ type: String, required: false, nullable: true })
  @IsOptionalPrice()
  customPrice?: string;

  @ApiProperty({
    type: () => PromotionChoiceDto,
    required: false,
    description:
      'Discount of the line; missing = AUTO (the best). A line with customPrice has no discount',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PromotionChoiceDto)
  promotion?: PromotionChoiceDto;

  @ApiProperty({
    type: () => AbonementChoiceDto,
    required: false,
    description:
      'Abonement of the line (docs/loyalty-stage3-api.md, section 5). Missing: AUTO; in POST pricing with bookingId the stored choice of the item at the same position with the same service. Online (no cabinet token) only AUTO and NONE. A line by an abonement has no discount and no custom price; AUTO skips a line with a custom price',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => AbonementChoiceDto)
  abonement?: AbonementChoiceDto;
}
