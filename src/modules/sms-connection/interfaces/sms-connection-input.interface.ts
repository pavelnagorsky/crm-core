import { SmsProviderKind } from '@prisma/client';

export interface SmsConnectionInput {
  provider: SmsProviderKind;
  login: string;
  /** Absent: keep the stored one, allowed only for the same provider and login. */
  secret?: string;
  sender: string | null;
}
