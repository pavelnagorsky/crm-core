import { PhoneCodeToSend } from './phone-code-to-send.interface.js';
import { PhoneVerificationResult } from './phone-verification-result.interface.js';

export interface ReservedPhoneCode {
  result: PhoneVerificationResult;
  /** Null: nothing to send, the result is the answer. */
  sms: PhoneCodeToSend | null;
}
