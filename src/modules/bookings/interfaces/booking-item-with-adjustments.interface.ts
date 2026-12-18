import { BookingItem, BookingItemPriceAdjustment, DurationMode } from '@prisma/client';
import { BookingItemAbonementCounter } from './booking-item-abonement-counter.interface.js';

/**
 * A booking item as responses read it. Reads through bookingWithItemsInclude carry the price
 * layers; an item read without them shows no layers.
 */
export interface BookingItemWithAdjustments extends BookingItem {
  priceAdjustments?: BookingItemPriceAdjustment[];
  /** The counter of an item paid by an abonement; absent when read without it. */
  abonementCounter?: BookingItemAbonementCounter | null;
  /** The duration mode of the line's service: RANGE - an hourly line. */
  service: { durationMode: DurationMode };
}
