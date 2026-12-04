export interface StaffCertificatesExpiringNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  /** ONE or MANY: picks the subject and the text. */
  variant: 'ONE' | 'MANY';
  count: number;
  /** «150,00 BYN»: the sum of the balances. */
  balance: string;
  /** «18 дек»: the latest expiry. */
  untilLabel: string;
  /** The certificates of the brand. */
  certificatesUrl: string;
}
