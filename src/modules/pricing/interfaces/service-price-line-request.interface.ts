import { Prisma } from '@prisma/client';

export interface ServicePriceLineRequest {
  serviceId: string;
  /** Assigned staff member; null in a preview without staff. */
  staffId: string | null;
  customPrice: Prisma.Decimal | null;
  /** A service added to a bundle visit, priced on its own (QuoteLineRequest.outsideBundle). */
  outsideBundle?: boolean;
  /**
   * The line of the contact (BookingItem.clientShare). False - a guest of the company: no
   * abonement and no promotions by client (new client, birthday, per-client limit). Missing: true.
   */
  clientShare?: boolean;
}
