import { SmsConnectionStatus, SmsProviderKind } from '@prisma/client';
import { SmsGateway } from '../../../shared/sms/interfaces/sms-gateway.interface.js';

export interface ActiveSmsConnection {
  gateway: SmsGateway;
  provider: SmsProviderKind;
  /** Null: no sender name yet, nothing can be sent. */
  sender: string | null;
  status: SmsConnectionStatus;
}
