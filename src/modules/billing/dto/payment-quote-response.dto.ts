import { ApiProperty } from '@nestjs/swagger';
import { RenewalQuoteDto } from './renewal-quote.dto.js';
import { BillingPeriod } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentQuote } from '../interfaces/payment-quote.interface.js';
import { BillingLimitsDto } from './billing-limits.dto.js';
import { BillingPlanSummaryDto } from './billing-plan-summary.dto.js';
import { BillingUsageDto } from './billing-usage.dto.js';
import { ConvertedRemainderDto } from './converted-remainder.dto.js';

/** What a payment made today buys (plan sections 4.2, 4.3). */
export class PaymentQuoteResponseDto {
  @ApiProperty({ type: () => BillingPlanSummaryDto })
  plan: BillingPlanSummaryDto;

  @ApiProperty({ enum: BillingPeriod, enumName: 'BillingPeriod' })
  billingPeriod: BillingPeriod;

  @ApiProperty({ example: 'BY', description: 'Country of the price' })
  countryCode: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiPrice()
  amount: string;

  @ApiProperty({ type: String, format: 'date-time' })
  periodStart: Date;

  @ApiProperty({ type: String, format: 'date-time', description: 'Exclusive' })
  periodEnd: Date;

  @ApiProperty({
    type: () => ConvertedRemainderDto,
    nullable: true,
    description:
      'Paid days of the current plan as days of the chosen one; null: nothing to convert',
  })
  converted: ConvertedRemainderDto | null;

  @ApiProperty({
    type: () => BillingLimitsDto,
    description: 'Limits of the chosen plan',
  })
  limits: BillingLimitsDto;

  @ApiProperty({ type: () => BillingUsageDto })
  usage: BillingUsageDto;

  @ApiProperty({ description: 'Usage fits the limits of the chosen plan' })
  fits: boolean;

  @ApiProperty({
    description:
      'A request will be accepted: the usage fits, or the brand is blocked',
  })
  allowed: boolean;

  @ApiProperty({ description: 'way: ONLINE will be accepted' })
  canPayOnline: boolean;

  @ApiProperty({
    type: () => RenewalQuoteDto,
    nullable: true,
    description: 'null: «С автопродлением» is not on offer',
  })
  renewal: RenewalQuoteDto | null;

  @ApiProperty({
    description:
      'Paid without auto-renewal, this switches off the one that is on: it goes on with something else',
  })
  stopsRenewal: boolean;

  static fromEntity(quote: PaymentQuote): PaymentQuoteResponseDto {
    return Object.assign(new PaymentQuoteResponseDto(), {
      plan: BillingPlanSummaryDto.fromEntity(quote.plan),
      billingPeriod: quote.billingPeriod,
      countryCode: quote.price.countryCode,
      currency: quote.price.currency,
      amount: MoneyUtils.format(quote.price.amount),
      periodStart: quote.periodStart,
      periodEnd: quote.periodEnd,
      converted: quote.converted,
      limits: BillingLimitsDto.fromEntity(quote.limits),
      usage: BillingUsageDto.fromEntity(quote.usage),
      fits: quote.fits,
      allowed: quote.allowed,
      canPayOnline: quote.canPayOnline,
      renewal: RenewalQuoteDto.of(quote.renewal),
      stopsRenewal: quote.stopsRenewal,
    });
  }
}
