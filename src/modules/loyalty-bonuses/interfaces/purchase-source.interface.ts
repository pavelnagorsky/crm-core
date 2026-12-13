import { LoyaltyPurchaseSource, Prisma } from '@prisma/client';

/**
 * A visit or a sale as it is now, read for its purchase (docs/loyalty-stage2-api.md, section 3).
 * Money is after all discounts; cash and card marks are never read.
 */
export interface PurchaseSource {
  source: LoyaltyPurchaseSource;
  bookingId: string | null;
  orderId: string | null;
  clientId: string | null;
  locationId: string;
  /** Start of the visit or occurredAt of the sale. */
  occurredAt: Date;
  /** The visit is completed and not deleted / the sale stands and has a confirmed line; a client is not required here. */
  live: boolean;
  /** Services, bundles and custom lines. */
  services: Prisma.Decimal;
  /** Certificates and abonements net of the money given back for them. */
  prepaid: Prisma.Decimal;
  /** Products net of returns. */
  products: Prisma.Decimal;
  /** Paid with certificates and bonuses, net of refunds. */
  nonMoney: Prisma.Decimal;
}
