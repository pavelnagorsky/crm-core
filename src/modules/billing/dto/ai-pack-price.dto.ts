import { ApiProperty } from '@nestjs/swagger';
import { AiPackPrice, BillingPeriod } from '@prisma/client';
import { IsEnum, Matches } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

/** Price of a pack in a country. */
export class AiPackPriceDto {
  @ApiProperty({ example: 'BY' })
  @TrimString()
  @Matches(regularExpressions.countryCode)
  countryCode: string;

  @ApiProperty({ enum: BillingPeriod, enumName: 'BillingPeriod' })
  @IsEnum(BillingPeriod)
  billingPeriod: BillingPeriod;

  @ApiProperty({
    example: 'BYN',
    description: 'One for all packs of a country',
  })
  @TrimString()
  @Matches(regularExpressions.currencyCode)
  currency: string;

  @IsPositivePrice()
  amount: string;

  static fromEntity({
    countryCode,
    billingPeriod,
    currency,
    amount,
  }: AiPackPrice): AiPackPriceDto {
    return Object.assign(new AiPackPriceDto(), {
      countryCode,
      billingPeriod,
      currency,
      amount: MoneyUtils.format(amount),
    });
  }
}
