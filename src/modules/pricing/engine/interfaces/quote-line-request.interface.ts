import { LineSpan } from './line-span.interface.js';

/** One service line to price. Money is in integer minor units. */
export interface QuoteLineRequest {
  serviceId: string;
  /** Assigned staff member; null when not chosen yet (preview). */
  staffId: string | null;
  /** Price set by an administrator; replaces the total, the layers stay as history. */
  customPrice: number | null;
  /**
   * A service added to a bundle visit: priced on its own, as a separate service, while the
   * other lines stay the bundle. Ignored without a bundle.
   */
  outsideBundle?: boolean;
  /**
   * The line of the contact (BookingItem.clientShare). False - a guest of the company: no
   * abonement, no client or level discount and no promotions by client (new client, birthday,
   * per-client limit). Missing: true.
   */
  clientShare?: boolean;
  /**
   * An hourly (RANGE) line: the moments of its start and end without the buffer, UTC ms
   * (docs/resources-rental-tech.md, 5.2). The price is the hour price over the local segments of this span.
   * Missing on FIXED lines and on RANGE previews without a time: the default length from the visit start.
   */
  span?: LineSpan;
  /**
   * An hourly line without a span: its length in minutes. A quote prices it from the visit start,
   * priceRange from every start that may change the price. Missing: the default length in a quote,
   * the price of an hour in priceRange and daySegments. Ignored on FIXED lines.
   */
  minutes?: number;
  /**
   * Guests on a resource line (docs/resources-rental-tech.md, 6), 1 by default: over the included ones each adds
   * the extra price per hour (RANGE) or per visit (FIXED) as the PEOPLE layer. The line is the client's share.
   * On a group service - its seats (docs/companies-groups-tech.md, 7.1): the first is the client's, the rest guests'.
   */
  people?: number;
}
