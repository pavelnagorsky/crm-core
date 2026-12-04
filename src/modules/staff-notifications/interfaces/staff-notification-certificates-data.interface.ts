import { StaffNotificationKind } from '@prisma/client';

/** Certificates sold by the location expire in 14 days. */
export interface StaffNotificationCertificatesData {
  kind: typeof StaffNotificationKind.CERTIFICATES_EXPIRING;
  count: number;
  /** Sum of the balances, decimal string. */
  balance: string;
  currency: string;
  /** The latest expiry among them, location calendar day `YYYY-MM-DD`. */
  until: string;
}
