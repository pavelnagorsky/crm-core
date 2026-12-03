import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** A CERTIFICATE payment record voided by a replacement, a void or an undo: REDEEM_REVERSAL. */
export interface ReverseRedeemInput {
  accountId: string;
  /** Positive: the amount of the voided record. */
  amount: Prisma.Decimal;
  /** The voided CERTIFICATE Payment record (the one its REDEEM line names). */
  paymentId: string;
  orderId: string;
  bookingId: string | null;
  locationId: string;
  /**
   * occurredAt of the voided payment, so period reports net the pair out (the ledger dates
   * the line no earlier than the ISSUE, like the REDEEM).
   */
  occurredAt: Date;
  reason: string | null;
  /**
   * True when the replacing payment of the same transaction spends this certificate again:
   * the client link made by the voided payment stays. Otherwise the link is removed when this
   * payment (or one of `replacedPaymentIds`) made it, nobody linked it by hand after, and the
   * client has no other active payment with the certificate.
   */
  keepClientLink: boolean;
  /**
   * CERTIFICATE records of this account that the voided record replaced, through the
   * replacement chain of the order without a gap: their client link moved to it without a
   * journal line. Empty when it replaced none.
   */
  replacedPaymentIds: readonly string[];
  actor: AuditActor;
}
