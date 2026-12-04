import { SmsMessageKind } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** An SMS to a client finally failed (no more retries). Test SMS do not publish it. */
export const SmsMessageFailed = defineDomainEvent<{
  smsMessageId: string;
  kind: SmsMessageKind;
  bookingId: string | null;
}>('sms.message-failed');
