import { PhoneVerificationReason } from '../enums/phone-verification-reason.enum.js';
import { PhoneVerificationState } from '../enums/phone-verification-state.enum.js';

export interface PhoneVerificationResult {
  state: PhoneVerificationState;
  verificationId: string | null;
  expiresAt: Date | null;
  resendAt: Date | null;
  canRequestWithoutCodeAt: Date | null;
  reason: PhoneVerificationReason | null;
}
