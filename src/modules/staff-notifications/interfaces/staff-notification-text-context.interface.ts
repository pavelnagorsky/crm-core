import { ProductUnit } from '@prisma/client';
import { LocationTerms } from '../../location/terms/interfaces/location-terms.interface.js';

/** What the words of a notification need besides its data. */
export interface StaffNotificationTextContext {
  byClient: boolean;
  timezone: string;
  now: Date;
  /** Words of the location for people and resources; the default ones for a brand row. */
  terms: LocationTerms;
  /** Short units of stock: «шт», «мл». */
  units: Record<ProductUnit, string>;
  /** The branch, for the bot; null in the bell, which is already open in one. */
  place: string | null;
}
