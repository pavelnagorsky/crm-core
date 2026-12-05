import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { AbonementVoided } from '../events/loyalty.events.js';
import { AccountTypePolicy } from '../interfaces/account-type-policy.interface.js';

/** An abonement: visits per counter, covered through pricing, never pays (docs/loyalty-stage3-api.md). */
export const ABONEMENT_POLICY: AccountTypePolicy = {
  type: LoyaltyAccountType.ABONEMENT,
  notFound: ErrorCode.ABONEMENT_NOT_FOUND,
  alreadyUsed: ErrorCode.ABONEMENT_ALREADY_USED,
  untouchedKinds: [
    LoyaltyEntryKind.ISSUE,
    LoyaltyEntryKind.CLIENT_LINKED,
    LoyaltyEntryKind.START,
    LoyaltyEntryKind.EXTEND,
    LoyaltyEntryKind.FREEZE,
  ],
  voidedForSale: AbonementVoided,
};
