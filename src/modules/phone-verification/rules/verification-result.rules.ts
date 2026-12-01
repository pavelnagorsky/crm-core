import { PhoneVerificationState } from '../enums/phone-verification-state.enum.js';
import { PhoneVerificationResult } from '../interfaces/phone-verification-result.interface.js';

/** An answer with nothing but its state; the rest is filled by the caller. */
export function verificationResult(
  state: PhoneVerificationState,
): PhoneVerificationResult {
  return {
    state,
    verificationId: null,
    expiresAt: null,
    resendAt: null,
    canRequestWithoutCodeAt: null,
    reason: null,
  };
}
