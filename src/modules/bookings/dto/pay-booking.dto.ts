import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsOptional,
  IsUUID,
} from 'class-validator';
import { ExpectedVersionField } from '../../../shared/decorators/expected-version-field.decorator.js';
import { IsOptionalPrice } from '../../../shared/decorators/is-price.decorator.js';
import { PaymentInputDto } from '../../payments/dto/payment-input.dto.js';

export class PayBookingDto extends PaymentInputDto {
  @ExpectedVersionField()
  expectedVersion: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    required: false,
    description:
      'Draft PRODUCT lines of the visit order to confirm (sell) before the payment, so it covers them. Needs order:write. Unknown line: 404 ORDER_ITEM_NOT_FOUND; not a draft product: 409 ORDER_ITEM_NOT_DRAFT; 409 ORDER_PRODUCT_NOT_SELLABLE, ORDER_SELLER_INVALID. NO_SHOW or CANCELLED booking: 409 BOOKING_PAYMENT_NOT_ALLOWED.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  confirmProductItemIds?: string[];

  @IsOptionalPrice(
    'Required with a non-empty confirmProductItemIds (400 VALIDATION_ERROR): Σ lineTotal of those lines the user saw. A different total after fresh pricing is 409 PRICE_CHANGED { expectedTotal, total, products, promoCode }. Part of the request hash.',
  )
  expectedProductTotal?: string | null;

  @ApiProperty({
    required: false,
    description:
      'With inventory:write: stock missing for the confirmed products is received as an adjustment (found during a sale) at the current average cost, in the same transaction. Ignored without the right (409 INVENTORY_INSUFFICIENT_STOCK { lines }). Not part of the request hash.',
  })
  @IsOptional()
  @IsBoolean()
  adjustMissingStock?: boolean;
}
