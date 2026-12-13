import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { AccountRedeemedData } from './account-redeemed-data.interface.js';
import { AccountVoidedForSaleData } from './account-voided-for-sale-data.interface.js';
import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';
import { RedeemCheck } from './redeem-check.interface.js';
import { RedeemIneligibility } from './redeem-ineligibility.interface.js';

/**
 * What the ledger does differently per account type (docs/refactoring-plan.md, D6): its errors,
 * what a sale void tolerates and whether it pays. Data, not a service: a new type (bonus) is one
 * more policy, the ledger code stays as it is. Events and audit of the cabinet operations live in
 * the cabinet policy (`AccountOperationsPolicy`).
 */
export interface AccountTypePolicy {
  type: LoyaltyAccountType;
  /** 404 for an unknown account or one of another type. */
  notFound: ErrorCodeEntry;
  /** 409 of a sale void that meets an account already used; absent for a type no sale sells (bonus). */
  alreadyUsed?: ErrorCodeEntry;
  /** Lines a sale void tolerates: the account was not touched. */
  untouchedKinds: readonly LoyaltyEntryKind[];
  /**
   * Why the account cannot pay `check.amount` now, in the contract order of its type; null when it
   * may. Absent for a type that never pays (an abonement covers visits through pricing).
   */
  redeemIneligibility?(
    account: LoyaltyAccountWithLocations | null,
    check: RedeemCheck,
  ): RedeemIneligibility | null;
  /** The account stays ACTIVE at a zero balance (a bonus account): a payment never makes it USED. */
  alwaysActive?: boolean;
  /** Published with a REDEEM line, unless the payment replaces one that took the same amount. */
  redeemed?: DomainEventType<AccountRedeemedData>;
  /** Published for each account of this type a sale void voided (`voidForSale`). */
  voidedForSale?: DomainEventType<AccountVoidedForSaleData>;
}
