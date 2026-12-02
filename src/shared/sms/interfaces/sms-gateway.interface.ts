import { SmsBalance } from './sms-balance.interface.js';
import { SmsCheckResult } from './sms-check-result.interface.js';
import { SmsDeliveryStatus } from './sms-delivery-status.interface.js';
import { SmsGatewayMessage } from './sms-gateway-message.interface.js';
import { SmsGatewaySendResult } from './sms-gateway-send-result.interface.js';

/** A location's own account at an SMS service. */
export interface SmsGateway {
  /** Login and the sender names of the account. Never throws. */
  check(): Promise<SmsCheckResult>;

  /** Never throws: every failure is a result. */
  send(message: SmsGatewayMessage): Promise<SmsGatewaySendResult>;

  /** By service message id; ids the service did not answer for are left out. Never throws. */
  statuses(ids: string[]): Promise<Map<string, SmsDeliveryStatus>>;

  /** Null when the service did not answer. Never throws. */
  balance(): Promise<SmsBalance | null>;
}
