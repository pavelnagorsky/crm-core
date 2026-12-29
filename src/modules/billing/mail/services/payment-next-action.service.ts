import { Injectable } from '@nestjs/common';
import {
  PaymentSource,
  ProviderOperationState,
  SubscriptionPayment,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PaymentNextActionType } from '../../enums/payment-next-action-type.enum.js';
import { PaymentNextAction } from '../../interfaces/payment-next-action.type.js';
import { PageActionType } from '../../payments/online/enums/page-action-type.enum.js';
import { PageAction } from '../../payments/online/interfaces/page-action.type.js';
import { ProviderOperationService } from '../../payments/online/services/provider-operation.service.js';

const NONE: PaymentNextAction = { type: PaymentNextActionType.NONE };

/** What the owner does next with a payment: wait for a manager, go and pay, nothing. */
@Injectable()
export class PaymentNextActionService {
  constructor(private readonly operations: ProviderOperationService) {}

  async forPayment(payment: SubscriptionPayment): Promise<PaymentNextAction> {
    if (payment.status !== SubscriptionPaymentStatus.PENDING) return NONE;
    if (payment.source === PaymentSource.ONLINE) return this.toPage(payment.id);
    return {
      type: PaymentNextActionType.INSTRUCTIONS,
      reference: PaymentReference.format(payment.number),
      amount: MoneyUtils.format(payment.amount),
      currency: payment.currency,
      expiresAt: payment.expiresAt,
    };
  }

  /** Nothing while the money is moving: a second try could take it twice. */
  private async toPage(paymentId: string): Promise<PaymentNextAction> {
    const page = await this.operations.pageOf(paymentId);
    if (
      page?.state !== ProviderOperationState.OPEN ||
      page.authorizedAt ||
      page.expiresAt <= new Date()
    )
      return NONE;
    const action = page.pageAction as unknown as PageAction;
    const { expiresAt } = page;
    return action.type === PageActionType.REDIRECT
      ? { type: PaymentNextActionType.REDIRECT, url: action.url, expiresAt }
      : {
          type: PaymentNextActionType.FORM_POST,
          url: action.url,
          fields: action.fields,
          expiresAt,
        };
  }
}
