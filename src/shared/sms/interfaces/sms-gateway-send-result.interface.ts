import { SmsErrorCode } from '../enums/sms-error-code.enum.js';
import { SmsGatewaySendStatus } from '../enums/sms-gateway-send-status.enum.js';

export interface SmsGatewaySendResult {
  status: SmsGatewaySendStatus;
  /** SENT only. */
  providerMessageId: string | null;
  /** REJECTED and RETRY: why; null otherwise. */
  error: SmsErrorCode | null;
  /** The service's own code or the network error, for the log; never holds the text, the phone or credentials. */
  detail: string | null;
}
