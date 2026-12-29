import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PaymentRefundAccess,
  PaymentSource,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { RefundAmountCalculator } from '../compute/refund-amount.calculator.js';
import { RefundProjection } from '../interfaces/refund-projection.interface.js';
import { RefundQuestion } from '../interfaces/refund-question.interface.js';
import { AiRefundService } from './ai-refund.service.js';
import { PlanRefundService } from './plan-refund.service.js';

type Tx = Prisma.TransactionClient;

/** What a refund would do, whatever the payment was for. Under the lock when it is written after that. */
@Injectable()
export class RefundProjectionService {
  constructor(
    private readonly plan: PlanRefundService,
    private readonly ai: AiRefundService,
  ) {}

  async project(
    subscription: SubscriptionWithPlan,
    payment: SubscriptionPayment,
    question: RefundQuestion,
    tx: Tx,
  ): Promise<RefundProjection> {
    if (
      payment.status !== SubscriptionPaymentStatus.PAID ||
      payment.source === PaymentSource.GIFT
    )
      throw new AppException(
        ErrorCode.BILLING_REFUND_NOT_POSSIBLE,
        HttpStatus.CONFLICT,
      );
    switch (payment.purpose) {
      case SubscriptionPaymentPurpose.PLAN:
        return this.plan.project(subscription, payment, question, tx);
      case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING:
        return this.ai.project(subscription, payment, question, tx);
      case SubscriptionPaymentPurpose.OTHER:
        return RefundProjectionService.moneyOnly(payment.amount, question);
    }
  }

  /** A service of ours has no term, and money that bought nothing has nothing to take back. */
  static moneyOnly(
    paid: Prisma.Decimal,
    { refunded }: Pick<RefundQuestion, 'refunded'>,
  ): RefundProjection {
    return {
      calculation: RefundAmountCalculator.of(paid, [], refunded),
      outcomes: [
        {
          access: PaymentRefundAccess.KEEP,
          endsBefore: null,
          endsAfter: null,
          dialogs: null,
          facts: {},
          write: async () => undefined,
        },
      ],
    };
  }
}
