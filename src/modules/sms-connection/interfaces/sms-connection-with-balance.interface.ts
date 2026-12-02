import { SmsConnection } from '@prisma/client';
import { SmsBalance } from '../../../shared/sms/interfaces/sms-balance.interface.js';

export interface SmsConnectionWithBalance {
  connection: SmsConnection;
  /** Null: the service did not answer or the login is refused. */
  balance: SmsBalance | null;
}
