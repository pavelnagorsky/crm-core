import { DurationMode } from '@prisma/client';

/** Service of a booking selection; its price comes from PricingFacade. */
export interface BookingServiceSnapshot {
  id: string;
  title: string;
  /** RANGE: the line is priced by its span and a custom time sets its length. */
  durationMode: DurationMode;
  /** The length of the line: the catalog one, or the one chosen for an hourly service. */
  durationMinutes: number;
  bufferMinutes: number;
  /** A service added to a bundle visit: priced on its own (BookingItem.outsideBundle). */
  outsideBundle?: boolean;
}
