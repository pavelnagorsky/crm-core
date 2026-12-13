import { LoyaltyAccountType } from '../../loyalty/enums/loyalty-account-type.enum.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';

/**
 * Methods paid from a loyalty account (docs/loyalty-stage2-api.md, section 6), in the order they
 * take a payment and a refund: certificates, then bonuses.
 */
export const ACCOUNT_METHODS: readonly PaymentMethod[] = [
  PaymentMethod.CERTIFICATE,
  PaymentMethod.BONUS,
];

/** The loyalty account type a payment record of the method moves. */
export const ACCOUNT_TYPE_BY_METHOD: Readonly<Partial<Record<PaymentMethod, LoyaltyAccountType>>> = {
  [PaymentMethod.CERTIFICATE]: LoyaltyAccountType.CERTIFICATE,
  [PaymentMethod.BONUS]: LoyaltyAccountType.BONUS,
};
