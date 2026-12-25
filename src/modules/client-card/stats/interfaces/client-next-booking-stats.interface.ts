import { Prisma } from '@prisma/client';

export interface ClientNextBookingStats {
  id: string;
  version: number;
  locationId: string;
  locationName: string;
  timezone: string;
  startAt: Date;
  services: string[];
  staff: string[];
  /** Services of the booking; null for a caller without client:read. */
  total: Prisma.Decimal | null;
  currency: string;
  canOpen: boolean;
}
