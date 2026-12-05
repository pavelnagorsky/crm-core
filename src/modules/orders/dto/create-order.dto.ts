import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsOptionalPrice } from '../../../shared/decorators/is-price.decorator.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { OrderPromoCodeField } from '../decorators/order-promo-code-field.decorator.js';
import { PaymentDetailsDto } from '../../payments/dto/payment-details.dto.js';
import { OrderAbonementItemDto } from './order-abonement-item.dto.js';
import { OrderCertificateItemDto } from './order-certificate-item.dto.js';
import { OrderProductItemDto } from './order-product-item.dto.js';

export class CreateOrderDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  clientId?: string | null;

  @ApiProperty({ type: String, format: 'date-time', required: false })
  @IsOptional()
  @IsDateString()
  occurredAt?: string;

  @ApiProperty({
    type: String,
    maxLength: 1000,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(1000)
  note?: string | null;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'Create and confirm all product items atomically.',
  })
  @IsOptional()
  @IsBoolean()
  confirmImmediately?: boolean;

  @ApiProperty({
    type: String,
    maxLength: 100,
    required: false,
    nullable: true,
    description:
      'Required when confirmImmediately is true. Reuse for retries of the same sale. A different request with the same key returns ORDER_IDEMPOTENCY_CONFLICT (409).',
  })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(100)
  idempotencyKey?: string | null;

  @OrderPromoCodeField(
    'Promo code of the sale, stored as entered even when it does not apply now (the draft is priced again on every write). The result is promoCode of POST orders/pricing.',
  )
  promoCode?: string | null;

  @IsOptionalPrice(
    'Required with confirmImmediately (400 VALIDATION_ERROR), ignored otherwise: totalAmount of POST orders/pricing the user saw, certificates included. A different total at confirmation is 409 PRICE_CHANGED { expectedTotal, total, products, promoCode } (total with the certificates); nothing is stored. Part of the sale request hash.',
  )
  expectedTotal?: string | null;

  @ApiProperty({
    type: () => OrderProductItemDto,
    isArray: true,
    description:
      'Products. At least one line in items or certificates (400 ORDER_QUANTITY_INVALID).',
  })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OrderProductItemDto)
  items: OrderProductItemDto[];

  @ApiProperty({
    type: () => OrderCertificateItemDto,
    isArray: true,
    required: false,
    description:
      'Gift certificates sold to the bearer, 0-20 (docs/loyalty-stage1-api.md, section 3). Only with confirmImmediately: true (400 CERTIFICATE_SALE_REQUIRES_CONFIRM). A CERTIFICATE line costs its nominal: no promo code, promotion, client discount or custom price. Each issues an ACTIVE certificate in the same transaction, not linked to the sale client. Part of expectedTotal and of the sale request hash.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderCertificateItemDto)
  certificates?: OrderCertificateItemDto[];

  @ApiProperty({
    type: () => OrderAbonementItemDto,
    isArray: true,
    required: false,
    description:
      'Abonements sold to the sale client, 0-20 (docs/loyalty-stage3-api.md, section 3). Only with confirmImmediately: true (400 ABONEMENT_SALE_REQUIRES_CONFIRM) and a clientId (400 ABONEMENT_REQUIRES_CLIENT). An ABONEMENT line costs the template price: no promo code, promotion, client discount or custom price; a certificate cannot pay it. Each issues an ACTIVE abonement of the client in the same transaction. Part of expectedTotal and of the sale request hash. At least one line in items, certificates or abonements.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderAbonementItemDto)
  abonements?: OrderAbonementItemDto[];

  @ApiProperty({
    type: () => PaymentDetailsDto,
    required: false,
    description:
      'How the client paid for the sale. Only with confirmImmediately: true (400 otherwise). Recorded atomically with the sale under its idempotencyKey and part of the sale request hash. Amount due: the sale total.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PaymentDetailsDto)
  payment?: PaymentDetailsDto;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'With confirmImmediately: when a tracked product lacks stock, receive the missing quantity as a stock adjustment («Найден при продаже») at the current average cost in the same transaction. Only with inventory:write; otherwise, or without it, a shortfall is 409 INVENTORY_INSUFFICIENT_STOCK { lines: [{ productId, productName, unit, missingQuantity }] }. Not part of the request hash: resend with the same key.',
  })
  @IsOptional()
  @IsBoolean()
  adjustMissingStock?: boolean;
}
