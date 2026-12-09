import { SmsConnectionStatus } from '@prisma/client';

export interface SmsConnectionHealth {
  status: SmsConnectionStatus | null;
  lowBalance: boolean;
  serviceFailed: boolean;
}
