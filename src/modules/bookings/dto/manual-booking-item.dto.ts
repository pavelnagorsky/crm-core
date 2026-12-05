import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { IsOptionalPrice } from '../../../shared/decorators/is-price.decorator.js';
import { PromotionChoiceDto } from '../../pricing/dto/promotion-choice.dto.js';
import { AbonementChoiceDto } from './abonement-choice.dto.js';

export class ManualBookingItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;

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
