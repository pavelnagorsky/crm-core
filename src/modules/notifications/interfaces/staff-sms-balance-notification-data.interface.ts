export interface StaffSmsBalanceNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  /** DAYS: lasts a day or more; SOON: less than a day. */
  variant: 'DAYS' | 'SOON';
  daysLeft: number;
  /** «210 SMS» or «12,50 BYN»; null when the service reports neither. */
  balance: string | null;
  /** The location's «Уведомления» section. */
  settingsUrl: string;
}
