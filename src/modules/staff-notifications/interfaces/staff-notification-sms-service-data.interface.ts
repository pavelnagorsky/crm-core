import { SmsProviderKind, StaffNotificationKind } from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';

/** The SMS service of the location refuses every message. */
export interface StaffNotificationSmsServiceData {
  kind: typeof StaffNotificationKind.SMS_SERVICE_FAILED;
  smsProvider: SmsProviderKind;
  smsError: SmsServiceError;
}
