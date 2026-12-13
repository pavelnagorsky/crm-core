import { ClientNotificationsRow } from './client-notifications-row.interface.js';

/**
 * What the cabinet form saves. Bonus and level settings are not in the form yet
 * (docs/loyalty-stage2-api.md, section 12, step 5): a save leaves them as they are.
 */
export type ClientNotificationsFormRow = Omit<
  ClientNotificationsRow,
  | 'locationId'
  | 'smsBonusEarned'
  | 'emailBonusEarned'
  | 'smsBonusReferral'
  | 'smsBonusExpiring'
  | 'smsLevelUp'
  | 'smsLevelExpiring'
  | 'emailBonusReferral'
  | 'emailBonusExpiring'
  | 'emailLevelUp'
  | 'emailLevelExpiring'
  | 'textBonusEarned'
  | 'textBonusReferral'
  | 'textBonusExpiring'
  | 'textLevelUp'
  | 'textLevelExpiring'
>;
