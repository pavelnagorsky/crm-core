import { SmsMessageKind } from '@prisma/client';

/** SMS about bonuses and levels (docs/loyalty-stage2-api.md, section 12). */
export type SmsBonusKind = Extract<
  SmsMessageKind,
  | 'BONUS_EARNED'
  | 'BONUS_REFERRAL'
  | 'BONUS_EXPIRING'
  | 'LEVEL_UP'
  | 'LEVEL_EXPIRING'
>;
