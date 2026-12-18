import { Prisma } from '@prisma/client';
import { QuoteLineRequest } from '../engine/interfaces/quote-line-request.interface.js';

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
  /** An hourly line: its span, or its length without a time (QuoteLineRequest.span, minutes). */
  span?: QuoteLineRequest['span'];
  minutes?: number;
  /** Guests on a resource line (QuoteLineRequest.people). */
  people?: number;
}
