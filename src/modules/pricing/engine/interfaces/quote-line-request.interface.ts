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
}
