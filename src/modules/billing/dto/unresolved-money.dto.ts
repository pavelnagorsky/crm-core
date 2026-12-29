import { ApiProperty } from '@nestjs/swagger';
import {
  NotAppliedReason,
  ProviderTransaction,
  ProviderTransactionKind,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { MoneyAction } from '../enums/money-action.enum.js';
import { PaymentMoneyCalculator } from '../compute/payment-money.calculator.js';
import { PaymentWithMoney } from '../interfaces/payment-with-money.interface.js';
import { moneyActions } from '../rules/unresolved-money.rules.js';

/** Money an administrator has to decide about. */
export class UnresolvedMoneyDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: ProviderTransactionKind,
    enumName: 'ProviderTransactionKind',
    description:
      'PAYMENT: it came and bought nothing. REFUND, CHARGEBACK: it went back past us',
  })
  kind: ProviderTransactionKind;

  @ApiProperty({
    enum: NotAppliedReason,
    enumName: 'NotAppliedReason',
    nullable: true,
    description: 'PAYMENT: why it bought nothing',
  })
  reason: NotAppliedReason | null;

  @ApiPrice()
  amount: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;

  @ApiProperty({
    enum: MoneyAction,
    enumName: 'MoneyAction',
    isArray: true,
    description: 'What can be done about it',
  })
  actions: MoneyAction[];

  static of(
    money: ProviderTransaction,
    payment: PaymentWithMoney,
  ): UnresolvedMoneyDto {
    return Object.assign(new UnresolvedMoneyDto(), {
      id: money.id,
      kind: money.kind,
      reason: money.reason,
      amount: MoneyUtils.format(money.amount),
      currency: money.currency,
      occurredAt: money.occurredAt,
      actions: moneyActions(money, {
        isPaid: payment.status === SubscriptionPaymentStatus.PAID,
        appliedUid: PaymentMoneyCalculator.of(payment).transaction?.uid ?? null,
      }),
    });
  }
}
