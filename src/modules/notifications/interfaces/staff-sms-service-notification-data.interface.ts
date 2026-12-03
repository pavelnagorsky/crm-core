export interface StaffSmsServiceNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  /** «RocketSMS» */
  providerName: string;
  /** SmsServiceError: the reason text is picked by it. */
  error: string;
  /** The location's «Уведомления» section, where the connection is fixed. */
  settingsUrl: string;
}
