import { Prisma } from '@prisma/client';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { CertificateMovement } from '../interfaces/certificate-movement.interface.js';
import { CertificateMovementRow } from '../interfaces/certificate-movement-row.interface.js';
import { VoidRefunds } from '../interfaces/void-refunds.interface.js';

const ZERO = new Prisma.Decimal(0);
const NO_REFUNDS: VoidRefunds = { closed: ZERO, money: ZERO };

/** Kinds that take the balance down by paying: REDEEM -, REDEEM_REVERSAL +, REFUND + (signed). */
const REDEEMED_KINDS: readonly LoyaltyEntryKind[] = [
  LoyaltyEntryKind.REDEEM,
  LoyaltyEntryKind.REDEEM_REVERSAL,
  LoyaltyEntryKind.REFUND,
];
/** Abonement visits that take its value down: VISIT -, VISIT_REVERSAL +, WRITE_OFF - (signed). */
export const ABONEMENT_REDEEMED_KINDS: readonly LoyaltyEntryKind[] = [
  LoyaltyEntryKind.VISIT,
  LoyaltyEntryKind.VISIT_REVERSAL,
  LoyaltyEntryKind.WRITE_OFF,
];
/** EXPIRE -, EXTEND + (the burnt balance of an extended certificate comes back). */
const EXPIRED_KINDS: readonly LoyaltyEntryKind[] = [
  LoyaltyEntryKind.EXPIRE,
  LoyaltyEntryKind.EXTEND,
];

/**
 * The movement of the certificates of one location from the signed sums of their journal lines
 * by kind. `opening` and `closing` are the balance at the period borders (sum of all lines up to
 * them); `redeemed`, `expired`, `voided` and `refunded` are shown positive. A void splits into
 * what was paid back (`refunded`) and what was left with the salon (`voided`). closing = opening +
 * sold - redeemed - expired - voided - refunded holds because every kind with an amount is in one
 * column.
 */
export function certificateMovement(
  rows: readonly CertificateMovementRow[],
  refunds: VoidRefunds = NO_REFUNDS,
): CertificateMovement {
  return movementOf(rows, REDEEMED_KINDS, refunds);
}

/**
 * The same for the abonements sold at a location, in money (`LoyaltyEntry.value`): visits and
 * write-offs are `redeemed`, the burnt value is `expired`.
 */
export function abonementMovement(
  rows: readonly CertificateMovementRow[],
  refunds: VoidRefunds = NO_REFUNDS,
): CertificateMovement {
  return movementOf(rows, ABONEMENT_REDEEMED_KINDS, refunds);
}

/** Column by column sum of two movements: certificates and abonements. */
export function totalMovement(
  first: CertificateMovement,
  second: CertificateMovement,
): CertificateMovement {
  return {
    opening: first.opening.plus(second.opening),
    sold: first.sold.plus(second.sold),
    redeemed: first.redeemed.plus(second.redeemed),
    expired: first.expired.plus(second.expired),
    voided: first.voided.plus(second.voided),
    refunded: first.refunded.plus(second.refunded),
    refundedMoney: first.refundedMoney.plus(second.refundedMoney),
    closing: first.closing.plus(second.closing),
  };
}

function movementOf(
  rows: readonly CertificateMovementRow[],
  redeemedKinds: readonly LoyaltyEntryKind[],
  refunds: VoidRefunds,
): CertificateMovement {
  const within = (kinds: readonly LoyaltyEntryKind[]) =>
    rows
      .filter((row) => kinds.includes(row.kind))
      .reduce((sum, row) => sum.plus(row.within), ZERO);
  const opening = rows.reduce((sum, row) => sum.plus(row.before), ZERO);
  const sold = within([LoyaltyEntryKind.ISSUE]);
  const redeemed = within(redeemedKinds).neg();
  const expired = within(EXPIRED_KINDS).neg();
  const voided = within([LoyaltyEntryKind.VOID]).neg().minus(refunds.closed);
  return {
    opening,
    sold,
    redeemed,
    expired,
    voided,
    refunded: refunds.closed,
    refundedMoney: refunds.money,
    closing: opening
      .plus(sold)
      .minus(redeemed)
      .minus(expired)
      .minus(voided)
      .minus(refunds.closed),
  };
}
