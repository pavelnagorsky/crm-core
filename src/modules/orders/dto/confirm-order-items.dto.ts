import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsPrice } from '../../../shared/decorators/is-price.decorator.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { PaymentDetailsDto } from '../../payments/dto/payment-details.dto.js';

export class ConfirmOrderItemsDto {
  @ApiProperty({ type: String, format: 'uuid', isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  itemIds: string[];

  /**
   * Σ lineTotal of the confirmed lines the user saw (order or POST orders/pricing). The lines
   * are priced again with fresh data; a different total is 409 PRICE_CHANGED. Part of the hash.
   */
  @IsPrice()
  expectedTotal: string;

  @ApiProperty({
    type: String,
    maxLength: 100,
    description: 'Required idempotency key for this group confirmation.',
  })
  @IsString()
  @TrimString()
  @IsNotEmpty()
  @MaxLength(100)
  idempotencyKey: string;

  @ApiProperty({
    type: () => PaymentDetailsDto,
    required: false,
    description:
      'Record or change the sale payment in the same operation, for the sale total after confirmation. Sales only: a visit order is paid through its booking (409 ORDER_PAYMENT_VIA_BOOKING). Part of the request hash.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PaymentDetailsDto)
  payment?: PaymentDetailsDto;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'When a tracked product lacks stock, receive the missing quantity as a stock adjustment («Найден при продаже») at the current average cost in the same transaction. Only with inventory:write; otherwise, or without it, a shortfall is 409 INVENTORY_INSUFFICIENT_STOCK { lines: [{ productId, productName, unit, missingQuantity }] }. Not part of the request hash: resend with the same key.',
  })
  @IsOptional()
  @IsBoolean()
  adjustMissingStock?: boolean;
}
