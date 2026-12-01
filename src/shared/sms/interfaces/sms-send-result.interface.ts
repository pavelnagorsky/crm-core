import { SmsSendStatus } from '../enums/sms-send-status.enum.js';

export interface SmsSendResult {
  status: SmsSendStatus;
  providerId: string | null;
  /** For the log; never holds the text, the phone or credentials. */
  error?: string;
}
