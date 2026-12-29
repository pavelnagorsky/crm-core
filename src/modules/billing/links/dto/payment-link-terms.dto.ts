import { ApiProperty } from '@nestjs/swagger';
import {
  AiAddonPaymentKind,
  BillingPeriod,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaymentLinkTerms } from '../interfaces/payment-link-terms.type.js';

/** What is paid for and how much it costs. */
export class PaymentLinkTermsDto {
  @ApiProperty({
    enum: SubscriptionPaymentPurpose,
    enumName: 'SubscriptionPaymentPurpose',
  })
  purpose: SubscriptionPaymentPurpose;

  @ApiProperty({ type: String, nullable: true, description: 'PLAN' })
  planName: string | null;

  @ApiProperty({
    enum: BillingPeriod,
    enumName: 'BillingPeriod',
    nullable: true,
    description: 'null for a bigger pack of the AI and for OTHER',
  })
  billingPeriod: BillingPeriod | null;

  @ApiProperty({
    enum: AiAddonPaymentKind,
    enumName: 'AiAddonPaymentKind',
    nullable: true,
    description: 'AI: new months or a bigger pack for the paid ones',
  })
  addonKind: AiAddonPaymentKind | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'AI: dialogues a month',
  })
  addonDialogs: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'OTHER: what it is for',
  })
  title: string | null;

  @ApiPrice()
  amount: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  static of(terms: PaymentLinkTerms): PaymentLinkTermsDto {
    return PaymentLinkTermsDto.fill(new PaymentLinkTermsDto(), terms);
  }

  protected static fill<T extends PaymentLinkTermsDto>(
    dto: T,
    terms: PaymentLinkTerms,
  ): T {
    return Object.assign(dto, {
      purpose: terms.purpose,
      planName: terms.planName,
      billingPeriod: terms.billingPeriod,
      addonKind: terms.addonKind,
      addonDialogs: terms.addonDialogs,
      title: terms.title,
      amount: MoneyUtils.format(terms.amount),
      currency: terms.currency,
    });
  }
}
