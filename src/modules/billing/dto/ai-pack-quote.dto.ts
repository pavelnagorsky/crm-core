import { ApiProperty } from '@nestjs/swagger';
import { RenewalQuoteDto } from './renewal-quote.dto.js';
import { AiAddonPaymentKind, BillingPeriod } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PayableAiPackQuote } from '../interfaces/payable-ai-pack-quote.interface.js';

/** What is paid now and from when it works. */
export class AiPackQuoteDto {
  @ApiProperty({
    enum: AiAddonPaymentKind,
    enumName: 'AiAddonPaymentKind',
    description:
      'PERIOD: new months. UPGRADE: a bigger pack for the paid months, the amount is the difference',
  })
  kind: AiAddonPaymentKind;

  @ApiProperty({ example: 500, description: 'Dialogues a month' })
  dialogs: number;

  @ApiProperty({
    enum: BillingPeriod,
    enumName: 'BillingPeriod',
    nullable: true,
    description: 'null for UPGRADE',
  })
  billingPeriod: BillingPeriod | null;

  @ApiPrice()
  amount: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startsAt: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Exclusive',
  })
  endsAt: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'The plan ends before this term, at this moment: the AI does not work in a closed business. null: it does not',
  })
  planEndsAt: Date | null;

  @ApiProperty({ description: 'The way ONLINE is on offer' })
  canPayOnline: boolean;

  @ApiProperty({
    type: () => RenewalQuoteDto,
    nullable: true,
    description:
      'null: «С автопродлением» is not on offer. UPGRADE: the auto-renewal that is on goes on with this pack',
  })
  renewal: RenewalQuoteDto | null;

  @ApiProperty({
    description:
      'Paid without auto-renewal, this switches off the one that is on: it goes on with something else',
  })
  stopsRenewal: boolean;

  static fromEntity(quote: PayableAiPackQuote): AiPackQuoteDto {
    return Object.assign(new AiPackQuoteDto(), {
      kind: quote.kind,
      dialogs: quote.dialogs,
      billingPeriod: quote.billingPeriod,
      amount: MoneyUtils.format(quote.price.amount),
      currency: quote.price.currency,
      startsAt: quote.periodStart,
      endsAt: quote.periodEnd,
      planEndsAt: quote.planEndsAt,
      canPayOnline: quote.canPayOnline,
      renewal: RenewalQuoteDto.of(quote.renewal),
      stopsRenewal: quote.stopsRenewal,
    });
  }
}
