import { PhoneCodePurpose } from '../enums/phone-code-purpose.enum.js';

export interface StartPhoneVerification {
  locationId: string;
  phone: string;
  ip: string;
  verificationId?: string;
  purpose: PhoneCodePurpose;
}
