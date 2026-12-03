import { SmsMessage } from '@prisma/client';

/** What a send queued: the SMS and the id of the email, each null for a channel not used. */
export interface CertificateSendResult {
  sms: SmsMessage | null;
  emailId: string | null;
}
