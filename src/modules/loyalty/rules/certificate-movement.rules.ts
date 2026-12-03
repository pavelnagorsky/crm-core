import { Prisma } from '@prisma/client';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { CertificateMovement } from '../interfaces/certificate-movement.interface.js';
import { CertificateMovementRow } from '../interfaces/certificate-movement-row.interface.js';

const ZERO = new Prisma.Decimal(0);

/** Kinds that take the balance down by paying: REDEEM -, REDEEM_REVERSAL +, REFUND + (signed). */
const REDEEMED_KINDS: readonly LoyaltyEntryKind[] = [
  LoyaltyEntryKind.REDEEM,
  LoyaltyEntryKind.REDEEM_REVERSAL,
  LoyaltyEntryKind.REFUND,
];
/** EXPIRE -, EXTEND + (the burnt balance of an extended certificate comes back). */
const EXPIRED_KINDS: readonly LoyaltyEntryKind[] = [
  LoyaltyEntryKind.EXPIRE,
  LoyaltyEntryKind.EXTEND,
];

/**
 * The movement of the certificates of one location from the signed sums of their journal lines
 * by kind. `opening` and `closing` are the balance at the period borders (sum of all lines up to
 * them); `redeemed`, `expired` and `voided` are shown positive. closing = opening + sold -
 * redeemed - expired - voided holds because every kind with an amount is in one column.
 */
export function certificateMovement(
  rows: readonly CertificateMovementRow[],
): CertificateMovement {
  const within = (kinds: readonly LoyaltyEntryKind[]) =>
    rows
      .filter((row) => kinds.includes(row.kind))
      .reduce((sum, row) => sum.plus(row.within), ZERO);
  const opening = rows.reduce((sum, row) => sum.plus(row.before), ZERO);
  const sold = within([LoyaltyEntryKind.ISSUE]);
  const redeemed = within(REDEEMED_KINDS).neg();
  const expired = within(EXPIRED_KINDS).neg();
  const voided = within([LoyaltyEntryKind.VOID]).neg();
  return {
    opening,
    sold,
    redeemed,
    expired,
    voided,
    closing: opening.plus(sold).minus(redeemed).minus(expired).minus(voided),
  };
}
