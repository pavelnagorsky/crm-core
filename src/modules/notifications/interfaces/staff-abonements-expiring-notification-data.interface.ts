export interface StaffAbonementsExpiringNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  /** ONE or MANY: picks the subject and the text. */
  variant: 'ONE' | 'MANY';
  count: number;
  /** Free visits left on them. */
  visits: number;
  /** «18 дек»: the latest expiry. */
  untilLabel: string;
  /** The abonements of the brand. */
  abonementsUrl: string;
}
