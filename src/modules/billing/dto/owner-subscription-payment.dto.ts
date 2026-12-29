import { ApiProperty } from '@nestjs/swagger';
import { ProviderTransactionKind } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentMoneyCalculator } from '../compute/payment-money.calculator.js';
import { PaymentWithMoney } from '../interfaces/payment-with-money.interface.js';
import { PaymentDocumentDto } from './payment-document.dto.js';
import { SubscriptionPaymentDto } from './subscription-payment.dto.js';

/** A payment in the history of the owner. */
export class OwnerSubscriptionPaymentDto extends SubscriptionPaymentDto {
  @ApiPrice({ description: 'What has been returned; «0.00»: nothing' })
  refundedAmount: string;

  @ApiProperty({ description: 'A refund is on its way' })
  isRefunding: boolean;

  @ApiProperty({
    description: 'The money has come and bought nothing yet: we are on it',
  })
  isMoneyHeld: boolean;

  @ApiProperty({
    type: () => PaymentDocumentDto,
    isArray: true,
    description: 'What can be downloaded',
  })
  documents: PaymentDocumentDto[];

  static fromHistory(payment: PaymentWithMoney): OwnerSubscriptionPaymentDto {
    return Object.assign(
      SubscriptionPaymentDto.fill(new OwnerSubscriptionPaymentDto(), payment),
      {
        refundedAmount: MoneyUtils.format(
          PaymentMoneyCalculator.returned(payment),
        ),
        isRefunding: PaymentMoneyCalculator.isRefunding(payment),
        documents: PaymentDocumentDto.listOf(payment),
        isMoneyHeld: PaymentMoneyCalculator.unresolved(payment).some(
          ({ kind, isTest }) =>
            kind === ProviderTransactionKind.PAYMENT && !isTest,
        ),
      },
    );
  }
}
