import { LoyaltyAccountType, Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyExpiryOutcome } from '../enums/loyalty-expiry-outcome.enum.js';
import { LoyaltyExpiryStart } from './loyalty-expiry-start.interface.js';

/**
 * What the expiry job (`LoyaltyExpiryJob`) does differently per account type: the lines and events
 * of an expiry, who is told the last day is near and how. The job picks the accounts, locks them
 * and runs the checks every type shares; one handler per type.
 */
export interface LoyaltyExpiryHandler {
  type: LoyaltyAccountType;
  start?: LoyaltyExpiryStart;
  /**
   * Expiry of a locked ACTIVE account past its last day, with its events; null when nothing
   * changed.
   */
  expire(
    tx: Prisma.TransactionClient,
    account: LoyaltyAccountWithLocations,
    now: Date,
  ): Promise<LoyaltyExpiryOutcome | null>;
  /** What else an account needs to be told, besides a balance and a near last day. */
  expiringWhere: Prisma.LoyaltyAccountWhereInput;
  /** Accounts told together share one staff summary: the key of their group. */
  expiringGroupKey(row: { soldLocationId: string | null; currency: string }): string;
  /**
   * Tells the clients of locked accounts of one group (ACTIVE, last day near, not told yet) and
   * publishes the staff summary; marks the ones told. Returns how many were told.
   */
  tellExpiring(
    tx: Prisma.TransactionClient,
    accounts: readonly LoyaltyAccountWithLocations[],
    now: Date,
  ): Promise<number>;
  /**
   * The staff reminds the client of a locked ACTIVE account by hand: the same event as the
   * automatic notice, so the client gets the same message. False when there is nothing to tell
   * (no client, nothing left on the account); the caller marks it.
   */
  remind(
    tx: Prisma.TransactionClient,
    account: LoyaltyAccountWithLocations,
    actor: AuditActor,
  ): Promise<boolean>;
}
