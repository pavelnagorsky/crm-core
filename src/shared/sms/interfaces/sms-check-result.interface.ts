import { SmsErrorCode } from '../enums/sms-error-code.enum.js';
import { SmsSender } from './sms-sender.interface.js';

export type SmsCheckResult =
  { ok: true; senders: SmsSender[] } | { ok: false; error: SmsErrorCode };
