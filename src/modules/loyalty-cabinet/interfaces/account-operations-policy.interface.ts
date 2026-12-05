import { Prisma } from '@prisma/client';
import { AccountTypePolicy } from '../../loyalty/interfaces/account-type-policy.interface.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { AccountPublication } from './account-publication.interface.js';
import { PersonName } from './person-name.interface.js';

/**
 * What the cabinet operations of every type do differently (docs/refactoring-plan.md, D6): the
 * ledger policy, the events and audit entries, the refund check. One per type next to its
 * operations; `AccountOperationsService` runs the shared steps.
 */
export interface AccountOperationsPolicy {
  ledger: AccountTypePolicy;
  /** The account went to another client (`client`), or lost its client (null). */
  clientChanged(
    before: LoyaltyAccountWithLocations,
    previous: PersonName | null,
    client: (PersonName & { id: string }) | null,
    reason: string | null,
  ): AccountPublication;
  /** The last day moved to `validUntil` ("YYYY-MM-DD"). */
  extended(
    before: LoyaltyAccountWithLocations,
    after: LoyaltyAccountWithLocations,
    validUntil: string,
    reason: string,
  ): AccountPublication;
  /** Closed by hand; `amount` - the money given back as asked (null without a refund). */
  voided(
    before: LoyaltyAccountWithLocations,
    reason: string,
    amount: Prisma.Decimal | null,
    currency: string,
  ): AccountPublication;
  /** Checks of the refund against the locked account, before the void. */
  assertRefund(before: LoyaltyAccountWithLocations, amount: Prisma.Decimal): void;
}
