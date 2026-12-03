import { SmsProviderKind } from '@prisma/client';

/** The service as staff know it, in the email; the same names as the connection form. */
export const STAFF_SMS_PROVIDER_NAMES: Record<SmsProviderKind, string> = {
  [SmsProviderKind.ROCKET_SMS]: 'RocketSMS',
  [SmsProviderKind.SMS_ASSISTENT]: 'SMS-Assistent',
};
