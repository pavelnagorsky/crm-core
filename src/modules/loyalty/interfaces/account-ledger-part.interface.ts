import { Prisma } from '@prisma/client';
import { LoyaltyAccountChange } from './loyalty-account-change.interface.js';
import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';
import { LoyaltyEntryMeta } from './loyalty-entry-meta.interface.js';

/**
 * The lines of one account type for the operations every type has (`LoyaltyLedgerFacade`): money
 * for a certificate, visits per counter for an abonement. Each runs on an account the facade
 * locked and read in the open transaction.
 */
export interface AccountLedgerPart {
  /** EXPIRE of what is left (`reserved`: visits held by bookings, by counter id); not changed when nothing is due. */
  expire(
    account: LoyaltyAccountWithLocations,
    meta: LoyaltyEntryMeta,
    reserved: ReadonlyMap<string, number>,
  ): Promise<LoyaltyAccountChange>;
  /** EXTEND to `validUntil` (later than the current day, checked by the facade). */
  extend(
    account: LoyaltyAccountWithLocations,
    validUntil: Date,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountWithLocations>;
  /** VOID of what is left, `refundAmount` on the last line; null when already VOIDED. */
  void(
    account: LoyaltyAccountWithLocations,
    meta: LoyaltyEntryMeta,
    refundAmount: Prisma.Decimal | null,
  ): Promise<LoyaltyAccountWithLocations | null>;
  /** CLIENT_LINKED to `clientId`; not changed for the same client. */
  changeClient(
    account: LoyaltyAccountWithLocations,
    clientId: string | null,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountChange>;
}
