import { BusinessType } from '@prisma/client';

export interface AnalyticsBusinessType {
  /** Null: not named. */
  businessType: BusinessType | null;
  total: number;
  working: number;
  paying: number;
  bookings: number;
}
