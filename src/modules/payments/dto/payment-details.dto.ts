import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsOptionalPrice } from '../../../shared/decorators/is-price.decorator.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';
import { PaymentInputMethod } from '../enums/payment-input-method.enum.js';
import { PaymentCertificateDto } from './payment-certificate.dto.js';

/** A payment nested in an order operation that has its own idempotency key. */
export class PaymentDetailsDto {
  @ApiProperty({
    enum: PaymentInputMethod,
    enumName: 'PaymentInputMethod',
    required: false,
    nullable: true,
    description:
      'How the money part was paid: the remainder = amount due + active refunds - Σ certificates - bonus. CASH or CARD: one record for the whole remainder, no amounts in the request. MIXED: a cash and a card record, both amounts required. Optional with certificates or bonus: without it a remainder above 0 stays unmarked, in any tracking mode. Not sent when certificates and bonus cover everything (400 PAYMENT_SPLIT_INVALID otherwise) and never with payment tracking DISABLED. Neither method nor certificates: 400 PAYMENT_SPLIT_INVALID.',
  })
  @IsOptional()
  @IsEnum(PaymentInputMethod)
  method?: PaymentInputMethod | null;

  @IsOptionalPrice(
    'MIXED only, > 0. cashAmount + cardAmount must equal the remainder, otherwise 409 PAYMENT_AMOUNT_MISMATCH with responseValue { amountDue, requiredAmount } (requiredAmount is the remainder). Set with CASH or CARD, or not positive: 400 PAYMENT_SPLIT_INVALID.',
  )
  cashAmount?: string | null;

  @IsOptionalPrice('MIXED only, > 0. See cashAmount.')
  cardAmount?: string | null;

  @ApiProperty({
    type: () => PaymentCertificateDto,
    isArray: true,
    required: false,
    nullable: true,
    description:
      'Gift certificates of the payment, 1-5, each account once (400 PAYMENT_SPLIT_INVALID). One CERTIFICATE record per certificate. Their sum with bonus above the amount due plus active refunds: 409 CERTIFICATE_AMOUNT_EXCEEDS_DUE { requiredAmount }. Checks of each certificate (after the replaced payment gave its certificates back): 404 CERTIFICATE_NOT_FOUND { accountId }, 409 CERTIFICATE_VOIDED { accountId }, CERTIFICATE_EXPIRED { accountId, validUntil }, CERTIFICATE_WRONG_LOCATION { accountId }, CERTIFICATE_BALANCE_EXCEEDED { accountId, balance }, CERTIFICATE_SCOPE_EXCEEDED { accountId, eligibleAmount }. Without method the remainder stays unmarked; with payment tracking DISABLED only certificates are written. Part of the request hash.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => PaymentCertificateDto)
  certificates?: PaymentCertificateDto[] | null;

  @ApiProperty({
    type: Number,
    required: false,
    nullable: true,
    minimum: 1,
    example: 14,
    description:
      'Whole bonuses to pay from the bonus account of the visit or sale client (docs/loyalty-stage2-api.md, section 6), at least 1. One BONUS record, the REDEEM line on the account. Checked after the replaced payment gave its bonuses back, in this order: 409 BONUS_PROGRAM_DISABLED, BONUS_NO_CLIENT, BONUS_BALANCE_EXCEEDED { balance }, BONUS_LIMIT_EXCEEDED { maxAmount } (floor of the eligible lines after discounts × maxPaymentPercent / 100; eligible lines by bonusSpendScope, never certificates or abonements). Not with expectedAmount (400 PAYMENT_SPLIT_INVALID). Works the same with payment tracking DISABLED. Part of the request hash.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  bonus?: number | null;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    example: '2026-11-19T18:30:00',
    description:
      'When the money changed hands: local datetime of the location without offset. Not later than now + 5 minutes and not older than 366 days (400 PAYMENT_DATE_INVALID). Omitted: a visit of a past day takes its start, a sale of a past day its date, a replacement the date of the replaced payment, otherwise now.',
  })
  @IsOptional()
  @IsLocalDateTime()
  occurredAt?: string | null;
}
