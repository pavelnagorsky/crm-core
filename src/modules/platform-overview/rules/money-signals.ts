import { PlatformAttentionReason as Reason } from '@prisma/client';
import { TroubledPayment } from '../../billing/interfaces/troubled-payment.interface.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { AttentionSignal } from '../interfaces/attention-signal.interface.js';

/** Money nobody has decided about, a refund the payment company has refused, a charge it does not tell the end of. */
export function moneySignals(
  business: PlatformBusinessRow,
  payments: readonly TroubledPayment[],
): AttentionSignal[] {
  return payments.flatMap(
    ({ payment, unresolved, declinedRefund, lostCharge }) => {
      const signal = (
        reason: Reason,
        marker: string,
        dueAt: Date,
      ): AttentionSignal => ({
        reason,
        subjectId: business.id,
        business,
        user: null,
        marker,
        dueAt,
        payment,
      });
      return [
        ...unresolved.map(({ id, occurredAt }) =>
          signal(Reason.MONEY_UNRESOLVED, id, occurredAt),
        ),
        ...(declinedRefund
          ? [
              signal(
                Reason.REFUND_DECLINED,
                declinedRefund.id,
                declinedRefund.finishedAt ?? declinedRefund.createdAt,
              ),
            ]
          : []),
        ...(lostCharge
          ? [signal(Reason.CHARGE_UNKNOWN, lostCharge.id, lostCharge.createdAt)]
          : []),
      ];
    },
  );
}
