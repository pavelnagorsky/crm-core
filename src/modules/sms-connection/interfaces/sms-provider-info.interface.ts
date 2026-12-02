import { SmsProviderKind } from '@prisma/client';

export interface SmsProviderInfo {
  provider: SmsProviderKind;
  name: string;
  cabinetUrl: string;
  loginLabel: string;
  secretLabel: string;
  hint: string;
  /** True: the secret is shown while typed (RocketSMS md5 hash is copied, not a password). */
  secretVisible: boolean;
}
