import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { AccountTypePolicy } from '../interfaces/account-type-policy.interface.js';
import { bonusPaymentIneligibility } from '../rules/bonus-payment.rules.js';

/**
 * A bonus account (docs/loyalty-stage2-api.md): one per client of a brand, never sold, always
 * ACTIVE. It pays orders as the BONUS payment method (section 6): program, client, balance and
 * the limit of the eligible lines. No notice of a bonus payment.
 */
export const BONUS_POLICY: AccountTypePolicy = {
  type: LoyaltyAccountType.BONUS,
  notFound: ErrorCode.BONUS_ACCOUNT_NOT_FOUND,
  untouchedKinds: [],
  alwaysActive: true,
  redeemIneligibility: (account, check) => {
    if (!check.bonus) throw new Error('A bonus payment check needs its bonus context');
    return bonusPaymentIneligibility(account, check.amount, check.bonus);
  },
};
