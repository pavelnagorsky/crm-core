import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';

/** Account types a sale sells: they have sale columns and sale lines. A bonus account has neither. */
export type SoldAccountType = Exclude<LoyaltyAccountType, typeof LoyaltyAccountType.BONUS>;
