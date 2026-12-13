import { MailingSendStatus, SmsMessageStatus } from '@prisma/client';
import { MailingSendRowStatus } from '../enums/mailing-send-row-status.enum.js';

/**
 * What the mailing log shows (docs/mailings-api.md, section 3.7): a skip; a queued send whose
 * SMS was dropped before sending (the client booked or opted out) is cancelled; otherwise the
 * SMS status, every final failure as FAILED.
 */
export function mailingSendRowStatus(
  status: MailingSendStatus,
  sms: SmsMessageStatus | null,
): MailingSendRowStatus {
  if (status === MailingSendStatus.SKIPPED) return MailingSendRowStatus.SKIPPED;
  switch (sms) {
    case null:
      return MailingSendRowStatus.CANCELLED;
    case SmsMessageStatus.QUEUED:
      return MailingSendRowStatus.QUEUED;
    case SmsMessageStatus.SENT:
      return MailingSendRowStatus.SENT;
    case SmsMessageStatus.DELIVERED:
      return MailingSendRowStatus.DELIVERED;
    default:
      return MailingSendRowStatus.FAILED;
  }
}
