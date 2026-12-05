import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { CertificateRedeemed } from '../events/loyalty.events.js';
import { AccountTypePolicy } from '../interfaces/account-type-policy.interface.js';
import { certificatePaymentIneligibility } from '../rules/certificate-eligibility.rules.js';

/** A gift certificate: money, pays orders (docs/loyalty-stage1-api.md). */
export const CERTIFICATE_POLICY: AccountTypePolicy = {
  type: LoyaltyAccountType.CERTIFICATE,
  notFound: ErrorCode.CERTIFICATE_NOT_FOUND,
  alreadyUsed: ErrorCode.CERTIFICATE_ALREADY_USED,
  untouchedKinds: [LoyaltyEntryKind.ISSUE, LoyaltyEntryKind.EXTEND],
  redeemIneligibility: certificatePaymentIneligibility,
  redeemed: CertificateRedeemed,
};
