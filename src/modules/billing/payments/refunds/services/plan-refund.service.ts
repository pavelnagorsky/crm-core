import { Injectable } from '@nestjs/common';
import {
  PaymentRefundAccess,
  Prisma,
  Subscription,
  SubscriptionPayment,
} from '@prisma/client';
import { AccessDatesCalculator } from '../../../compute/access-dates.calculator.js';
import { GRACE_EXTENSION_RESET } from '../../../constants/grace-extension-reset.js';
import { PaidSpan } from '../../../interfaces/paid-span.interface.js';
import { PaidPeriodService } from '../../../subscriptions/services/paid-period.service.js';
import {
  FULL_REFUND_REASONS,
  REFUND_ACCESS,
} from '../constants/refund-access.js';
import { PlanRefundCalculator } from '../compute/plan-refund.calculator.js';
import { RefundAmountCalculator } from '../compute/refund-amount.calculator.js';
import { RefundOutcome } from '../interfaces/refund-outcome.interface.js';
import { RefundProjection } from '../interfaces/refund-projection.interface.js';
import { RefundQuestion } from '../interfaces/refund-question.interface.js';

type Tx = Prisma.TransactionClient;

/** A refund of a payment for the plan: how much, and what days are left. */
@Injectable()
export class PlanRefundService {
  constructor(private readonly paid: PaidPeriodService) {}

  async project(
    subscription: Subscription,
    payment: SubscriptionPayment,
    { reason, letterAt, refunded, now }: RefundQuestion,
    tx: Tx,
  ): Promise<RefundProjection> {
    const { timezone } = subscription;
    const spans = await this.paid.findAll(subscription.id, tx);
    const started = PlanRefundCalculator.startedMonths(
      spans,
      payment.id,
      letterAt,
      timezone,
    );
    const outcomes = REFUND_ACCESS[reason].map((access) =>
      this.outcome(
        subscription,
        access,
        PlanRefundCalculator.cut(
          spans,
          payment.id,
          access,
          started,
          now,
          timezone,
        ),
        tx,
      ),
    );
    return {
      calculation: RefundAmountCalculator.of(
        payment.amount,
        FULL_REFUND_REASONS.includes(reason) ? [] : started,
        refunded,
      ),
      outcomes,
    };
  }

  private outcome(
    subscription: Subscription,
    access: PaymentRefundAccess,
    spans: PaidSpan[],
    tx: Tx,
  ): RefundOutcome {
    const { id, paidUntil, trialEndsAt, accessEndsAt } = subscription;
    const isKept = access === PaymentRefundAccess.KEEP;
    const paidAfter = isKept ? paidUntil : (spans.at(-1)?.endsAt ?? null);
    return {
      access,
      endsBefore: accessEndsAt,
      endsAfter: AccessDatesCalculator.accessEndsAt(trialEndsAt, paidAfter),
      dialogs: null,
      facts: {
        paidUntilBefore: paidUntil,
        paidUntilAfter: paidAfter,
        moneyPaidUntil:
          spans.findLast(({ monthlyPrice }) => monthlyPrice)?.endsAt ?? null,
      },
      write: async () => {
        if (isKept) return;
        await this.paid.rewrite(id, spans, tx);
        await tx.subscription.update({
          where: { id },
          data: {
            ...(paidAfter
              ? AccessDatesCalculator.paidThrough(subscription, paidAfter)
              : {
                  paidUntil: null,
                  accessEndsAt: trialEndsAt,
                  billingAnchorDay: null,
                }),
            ...GRACE_EXTENSION_RESET,
          },
        });
      },
    };
  }
}
