import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  AiFeature,
  PaymentRefundAccess,
  PaymentRefundState,
  Prisma,
  SubscriptionPayment,
} from '@prisma/client';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { AiAddonService } from '../../../addons/services/ai-addon.service.js';
import { AiAddonMonth } from '../../../interfaces/ai-addon-month.interface.js';
import { AiUpgradedMonth } from '../../../interfaces/ai-upgraded-month.interface.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { AiRefundCalculator } from '../compute/ai-refund.calculator.js';
import { RefundAmountCalculator } from '../compute/refund-amount.calculator.js';
import {
  FULL_REFUND_REASONS,
  REFUND_ACCESS,
} from '../constants/refund-access.js';
import { RefundOutcome } from '../interfaces/refund-outcome.interface.js';
import { RefundProjection } from '../interfaces/refund-projection.interface.js';
import { RefundQuestion } from '../interfaces/refund-question.interface.js';

type Tx = Prisma.TransactionClient;

const FEATURE = AiFeature.CLIENT_BOOKING;

/** A refund of a payment for the AI: of its months or of a bigger pack for the paid ones. */
@Injectable()
export class AiRefundService {
  constructor(private readonly addons: AiAddonService) {}

  async project(
    subscription: SubscriptionWithPlan,
    payment: SubscriptionPayment,
    question: RefundQuestion,
    tx: Tx,
  ): Promise<RefundProjection> {
    const { months } = await this.addons.termsOf(
      subscription,
      FEATURE,
      tx,
      question.now,
    );
    return payment.addonKind === AiAddonPaymentKind.UPGRADE
      ? this.ofUpgrade(
          payment,
          months,
          question,
          await this.takenBack(payment, subscription.timezone, tx),
          tx,
        )
      : this.ofMonths(payment, months, question, subscription.timezone, tx);
  }

  private ofMonths(
    payment: SubscriptionPayment,
    months: AiAddonMonth[],
    { reason, letterAt, refunded, now }: RefundQuestion,
    timezone: string,
    tx: Tx,
  ): RefundProjection {
    const started = AiRefundCalculator.startedMonths(months, payment, letterAt);
    return {
      calculation: RefundAmountCalculator.of(
        payment.amount,
        FULL_REFUND_REASONS.includes(reason) ? [] : started,
        refunded,
      ),
      outcomes: REFUND_ACCESS[reason].map((access): RefundOutcome => {
        const left = AiRefundCalculator.cut(
          months,
          payment.id,
          access,
          letterAt,
          now,
          timezone,
        );
        return {
          access,
          endsBefore: months.at(-1)?.endsAt ?? null,
          endsAfter: left.at(-1)?.endsAt ?? null,
          dialogs: null,
          facts: {},
          write: () => this.rearrange(months, left, tx),
        };
      }),
    };
  }

  private ofUpgrade(
    payment: SubscriptionPayment,
    months: AiAddonMonth[],
    { reason, letterAt, refunded, now }: RefundQuestion,
    takenBack: Date | null,
    tx: Tx,
  ): RefundProjection {
    const upgraded = payment.upgradedFrom as unknown as
      AiUpgradedMonth[] | null;
    const started =
      upgraded &&
      AiRefundCalculator.startedUpgrades(months, upgraded, letterAt);
    const endsAt = months.at(-1)?.endsAt ?? null;
    // A payment from before the sizes were remembered: only its money can be returned.
    const choices = upgraded
      ? REFUND_ACCESS[reason]
      : [PaymentRefundAccess.KEEP];
    const outcomes = choices.flatMap((access): RefundOutcome[] => {
      const changes = AiRefundCalculator.downgraded(
        months,
        upgraded ?? [],
        access,
        letterAt,
        now,
      ).filter(({ month }) => !takenBack || month.startsAt <= takenBack);
      // An even bigger pack was bought on top of this one: that payment goes first.
      if (changes.some(({ month }) => month.dialogs !== payment.addonDialogs))
        return [];
      const [first] = changes;
      return [
        {
          access,
          endsBefore: endsAt,
          endsAfter: endsAt,
          dialogs: first
            ? {
                before: first.month.dialogs,
                after: first.dialogs,
                from: first.month.startsAt,
              }
            : null,
          facts: {},
          write: async () => {
            for (const { month, dialogs } of changes)
              await tx.aiAddonPeriod.update({
                where: { id: month.id },
                data: { dialogs },
              });
          },
        },
      ];
    });
    if (!outcomes.length)
      throw new AppException(
        ErrorCode.BILLING_REFUND_LATER_UPGRADE,
        HttpStatus.CONFLICT,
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

  /** A part of the money was returned before with the size of the months after this moment: they are not touched again. */
  private async takenBack(
    { id }: SubscriptionPayment,
    timezone: string,
    tx: Tx,
  ): Promise<Date | null> {
    const refunds = await tx.paymentRefund.findMany({
      where: {
        paymentId: id,
        state: PaymentRefundState.SUCCEEDED,
        access: { not: PaymentRefundAccess.KEEP },
      },
      select: { access: true, requestedOn: true },
    });
    if (!refunds.length) return null;
    return new Date(
      Math.min(
        ...refunds.map(({ access, requestedOn }) =>
          access === PaymentRefundAccess.REMOVE
            ? 0
            : TimeUtils.zonedDateStart(
                requestedOn.toISOString().slice(0, 10),
                timezone,
              ).getTime(),
        ),
      ),
    );
  }

  private async rearrange(
    before: AiAddonMonth[],
    after: AiAddonMonth[],
    tx: Tx,
  ): Promise<void> {
    const left = new Set(after.map(({ id }) => id));
    await tx.aiAddonPeriod.deleteMany({
      where: {
        id: { in: before.map(({ id }) => id).filter((id) => !left.has(id)) },
      },
    });
    // In turn: a moved month never lands on the start of the next one.
    for (const month of after) {
      if (before.includes(month)) continue;
      const { id, startsAt, endsAt, giftedDays } = month;
      await tx.aiAddonPeriod.update({
        where: { id },
        data: { startsAt, endsAt, giftedDays },
      });
    }
  }
}
