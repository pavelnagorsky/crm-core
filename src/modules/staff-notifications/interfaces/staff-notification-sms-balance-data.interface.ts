import { StaffNotificationKind } from '@prisma/client';

/** The SMS balance of the location lasts fewer than 7 days. */
export interface StaffNotificationSmsBalanceData {
  kind: typeof StaffNotificationKind.SMS_BALANCE_LOW;
  /** Messages left, when the service counts them. */
  smsLeft: number | null;
  /** Money left, decimal string, when the service reports it. */
  moneyLeft: string | null;
  /** Whole days left at the average use, at least 0. */
  daysLeft: number;
}
