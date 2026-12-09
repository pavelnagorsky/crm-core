import { Prisma } from '@prisma/client';
import { LoyaltyAccountType } from '@prisma/client';

/** An ACTIVE account of the location that ends soon, for the list «Сгорят». */
export interface ExpiringAccountRow {
  accountId: string;
  type: LoyaltyAccountType;
  clientId: string | null;
  clientName: string | null;
  clientPhone: string | null;
  /** The name of the abonement; for a certificate its code. */
  title: string;
  /** Abonement: visits left; certificate: null. */
  visitsLeft: number | null;
  /** Certificate: money left; abonement: visits left. */
  balance: Prisma.Decimal;
  /** Calendar day `YYYY-MM-DD`. */
  validUntil: string;
  remindedAt: Date | null;
  hasPhone: boolean;
}
