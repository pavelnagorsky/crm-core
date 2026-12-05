import { StaffNotificationKind } from '@prisma/client';

/** Abonements sold by the location expire in 14 days. */
export interface StaffNotificationAbonementsData {
  kind: typeof StaffNotificationKind.ABONEMENTS_EXPIRING;
  count: number;
  /** Free visits left on them. */
  visits: number;
  /** The latest expiry among them, location calendar day `YYYY-MM-DD`. */
  until: string;
}
