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
import { IsOptionalPrice } from '../../../shared/decorators/is-price.decorator.js';
import { PromotionChoiceDto } from '../../pricing/dto/promotion-choice.dto.js';
import { AbonementChoiceDto } from './abonement-choice.dto.js';

export class UpdateBookingItemPriceDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  id: string;

  @IsOptionalPrice(
    'The custom price of the item; null removes it. Missing: kept, except with a new durationMinutes, which resets it',
  )
  customPrice?: string | null;

  @ApiProperty({
    type: Number,
    required: false,
    minimum: 5,
    maximum: 1440,
    description:
      'A new length of an hourly line, any multiple of 5 (docs/resources-rental-tech.md, 5.1): allowed on a COMPLETED visit too. The line is priced again (needs expectedTotal); its custom price goes unless customPrice comes in the same request (the response then has warnings CUSTOM_PRICE_RESET). The lines after it move by the difference; a time that is not free is 409 BOOKING_SLOT_UNAVAILABLE. Not hourly or not a multiple of 5: 400 BOOKING_DURATION_INVALID; below 5 or above 1440: 400 VALIDATION_ERROR',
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
      'New guests of a resource line (docs/resources-rental-tech.md, 5.1 and 6): 1..Service.peopleMax, else 400 BOOKING_PEOPLE_INVALID; allowed on a COMPLETED visit too. The line is priced again (needs expectedTotal); its custom price goes unless customPrice comes in the same request (the response then has warnings CUSTOM_PRICE_RESET). The change is an event even when the price stays',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  people?: number;

  @ApiProperty({
    type: () => PromotionChoiceDto,
    required: false,
    description:
      'Pick the discount of the item again: the item gets fresh price layers at its final staff and time (after a move in the same request; send its current customPrice too), and the pick is stored (discountChoice). Missing: the stored layers and pick are kept.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PromotionChoiceDto)
  promotion?: PromotionChoiceDto;

  @ApiProperty({
    type: () => AbonementChoiceDto,
    required: false,
    description:
      'Pick the abonement of the item again (docs/loyalty-stage3-api.md, section 5): the item gets fresh price layers at its final staff and time and the pick is stored. Missing: the stored pick (abonementChoice) stays; a move, a staff or client change still checks it again. 400 BOOKING_REPRICE_COMPLETED for a COMPLETED, CANCELLED or NO_SHOW booking',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => AbonementChoiceDto)
  abonement?: AbonementChoiceDto;
}
