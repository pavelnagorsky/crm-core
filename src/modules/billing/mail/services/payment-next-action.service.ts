import { Injectable } from '@nestjs/common';
import {
  PaymentSource,
  SubscriptionPayment,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PaymentNextActionType } from '../../enums/payment-next-action-type.enum.js';
import { PaymentNextAction } from '../../interfaces/payment-next-action.type.js';

/** What the owner does next with a payment: wait for a manager, follow a redirect, nothing. */
@Injectable()
export class PaymentNextActionService {
  async forPayment(payment: SubscriptionPayment): Promise<PaymentNextAction> {
    if (
      payment.status !== SubscriptionPaymentStatus.PENDING ||
      payment.source !== PaymentSource.MANUAL
    )
      return { type: PaymentNextActionType.NONE };
    return {
      type: PaymentNextActionType.INSTRUCTIONS,
      reference: PaymentReference.format(payment.number),
      amount: MoneyUtils.format(payment.amount),
      currency: payment.currency,
      expiresAt: payment.expiresAt,
    };
  }
}
