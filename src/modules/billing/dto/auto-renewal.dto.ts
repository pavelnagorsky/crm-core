import { ApiProperty } from '@nestjs/swagger';
import { RenewalProblem, SubscriptionPaymentPurpose } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AutoRenewalView } from '../renewals/interfaces/auto-renewal-view.interface.js';

export class AutoRenewalDto {
  @ApiProperty({
    enum: SubscriptionPaymentPurpose,
    enumName: 'SubscriptionPaymentPurpose',
  })
  purpose: SubscriptionPaymentPurpose;

  @ApiProperty({
    description: 'false: there is a card, it can be switched on with it',
  })
  enabled: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'null with a problem: the card will not be charged. null without one: it is being charged now. In the past: the charge waits for another payment or a refund to end',
  })
  nextChargeAt: Date | null;

  @ApiPrice({
    description:
      'The next charge. When it is off or problem is TERMS_CHANGED: the present price, send it back as expectedAmount',
  })
  amount: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiProperty({
    enum: RenewalProblem,
    enumName: 'RenewalProblem',
    nullable: true,
  })
  problem: RenewalProblem | null;

  static of(view: AutoRenewalView | null): AutoRenewalDto | null {
    return (
      view &&
      Object.assign(new AutoRenewalDto(), {
        ...view,
        amount: MoneyUtils.format(view.amount),
      })
    );
  }
}
