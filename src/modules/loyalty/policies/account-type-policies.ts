import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { AccountTypePolicy } from '../interfaces/account-type-policy.interface.js';
import { ABONEMENT_POLICY } from './abonement.policy.js';
import { BONUS_POLICY } from './bonus.policy.js';
import { CERTIFICATE_POLICY } from './certificate.policy.js';

/** The policy of each account type; a new type adds its policy here. */
export const ACCOUNT_TYPE_POLICIES: Readonly<Record<LoyaltyAccountType, AccountTypePolicy>> = {
  [LoyaltyAccountType.CERTIFICATE]: CERTIFICATE_POLICY,
  [LoyaltyAccountType.ABONEMENT]: ABONEMENT_POLICY,
  [LoyaltyAccountType.BONUS]: BONUS_POLICY,
};
