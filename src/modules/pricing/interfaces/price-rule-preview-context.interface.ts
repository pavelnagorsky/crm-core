import { BookingCatalogSnapshot } from '../../services/catalog/interfaces/booking-catalog-snapshot.interface.js';
import { PricingRuleEntry } from '../engine/interfaces/pricing-rule-entry.interface.js';
import { PricingSnapshot } from '../engine/interfaces/pricing-snapshot.interface.js';
import { PriceRuleRecord } from './price-rule-record.interface.js';

/** What a rule preview reads once and every part of it works from. */
export interface PriceRulePreviewContext {
  locationId: string;
  draft: PriceRuleRecord;
  /** The draft as the engine reads it, switched on. */
  entry: PricingRuleEntry;
  /** The other live rules of the location. */
  others: PriceRuleRecord[];
  snapshot: PricingSnapshot;
  catalog: BookingCatalogSnapshot;
  /** Titles of the active services. */
  titles: ReadonlyMap<string, string>;
  today: string;
  nextDate: string | null;
  now: Date;
  timezone: string;
  currency: string;
}
