import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { AccountTypePolicy } from '../interfaces/account-type-policy.interface.js';

/**
 * A bonus account (docs/loyalty-stage2-api.md): one per client of a brand, never sold. Paying with
 * bonuses (`redeemIneligibility`: program, client, balance, limit) comes with the BONUS payment
 * method (section 6).
 */
export const BONUS_POLICY: AccountTypePolicy = {
  type: LoyaltyAccountType.BONUS,
  notFound: ErrorCode.BONUS_ACCOUNT_NOT_FOUND,
  untouchedKinds: [],
};
