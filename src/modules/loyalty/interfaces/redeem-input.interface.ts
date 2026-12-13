import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BonusRedeemContext } from './bonus-redeem-context.interface.js';

/** A payment record with a loyalty account (CERTIFICATE, BONUS): the REDEEM line of the account. */
export interface RedeemInput {
  accountId: string;
  /** Positive. */
  amount: Prisma.Decimal;
  /** The Payment record. */
  paymentId: string;
  /** The payment operation of the record: `loyalty.certificate-redeemed` carries it (a certificate). */
  paymentOperationId: string;
  /**
   * What this certificate paid in the payment this one replaces; null when it replaces none or
   * did not use the certificate. The same amount does not tell the client again.
   */
  replacedAmount: Prisma.Decimal | null;
  /** Brand of the order: the account must be of it (`AccountTypePolicy.redeemIneligibility`). */
  brandId: string;
  orderId: string;
  bookingId: string | null;
  locationId: string;
  /** occurredAt of the payment. */
  occurredAt: Date;
  /**
   * Client of the order (visit or sale), null without one. A certificate without a client gets
   * linked to it (CLIENT_LINKED in the same transaction); the line keeps it as the payer.
   */
  clientId: string | null;
  actor: AuditActor;
  /** A bonus payment: what its checks need beyond the account; required for BONUS. */
  bonus?: BonusRedeemContext;
}
