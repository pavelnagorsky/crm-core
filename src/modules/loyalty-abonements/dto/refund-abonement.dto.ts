import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsPrice } from '../../../shared/decorators/is-price.decorator.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';
import { IsClientPaymentKey } from '../../payments/decorators/is-client-payment-key.decorator.js';
import { ABONEMENT_REASON_MAX_LENGTH } from '../constants/loyalty-abonements.constants.js';

/** «Вернуть»: closes the abonement, with or without money back. */
export class RefundAbonementDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: ABONEMENT_REASON_MAX_LENGTH })
  @IsString()
  @TrimString()
  @IsNotEmpty()
  @MaxLength(ABONEMENT_REASON_MAX_LENGTH)
  reason: string;

  @IsPrice()
  @ApiProperty({
    type: String,
    example: '135.00',
    description:
      '0.00 - without money back. At most the price (409 ABONEMENT_REFUND_EXCEEDS_PRICE { price }); with payment tracking also at most what the sale order brought in net of its refunds (409 PAYMENT_REFUND_EXCEEDS_PAID { paidAmount }). The method is not asked: with payment tracking the refund goes to the payments of the sale split by how it was paid (certificates, then card, then cash; GET refund-split shows it).',
  })
  amount: string;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    example: '2026-12-04T10:00:00',
    description:
      'Local datetime of the sale location without offset; omitted: now. Same limits as a payment date (400 PAYMENT_DATE_INVALID).',
  })
  @IsOptional()
  @IsLocalDateTime()
  occurredAt?: string | null;

  @ApiProperty({
    type: String,
    maxLength: 100,
    description:
      'Like the key of a payment: a retry returns the first result. A different request with the key: 409 PAYMENT_IDEMPOTENCY_CONFLICT.',
  })
  @IsString()
  @TrimString()
  @IsNotEmpty()
  @MaxLength(100)
  @IsClientPaymentKey()
  idempotencyKey: string;
}
