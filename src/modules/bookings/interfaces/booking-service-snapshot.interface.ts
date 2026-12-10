/** Service of a booking selection; its price comes from PricingFacade. */
export interface BookingServiceSnapshot {
  id: string;
  title: string;
  durationMinutes: number;
  bufferMinutes: number;
  /** A service added to a bundle visit: priced on its own (BookingItem.outsideBundle). */
  outsideBundle?: boolean;
}
