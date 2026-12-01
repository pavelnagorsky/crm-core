import { SmsMessage } from './sms-message.interface.js';
import { SmsSendResult } from './sms-send-result.interface.js';

export interface SmsProvider {
  /** Never throws: every failure is a result. */
  send(message: SmsMessage): Promise<SmsSendResult>;

  /** Messages left on the account, or null when unknown. */
  credits(): Promise<number | null>;
}
