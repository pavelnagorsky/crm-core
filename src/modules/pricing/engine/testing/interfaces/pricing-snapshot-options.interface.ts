import { PricingBundleEntry } from '../../interfaces/pricing-bundle-entry.interface.js';
import { PricingLevelEntry } from '../../interfaces/pricing-level-entry.interface.js';
import { PricingPriceChangeEntry } from '../../interfaces/pricing-price-change-entry.interface.js';
import { PricingProductEntry } from '../../interfaces/pricing-product-entry.interface.js';
import { PricingRuleEntry } from '../../interfaces/pricing-rule-entry.interface.js';
import { PricingStaffEntry } from '../../interfaces/pricing-staff-entry.interface.js';

export interface PricingSnapshotOptions {
  /** Catalog price of each service, by id, in minor units. */
  services?: Record<string, number>;
  bundles?: PricingBundleEntry[];
  levels?: PricingLevelEntry[];
  staff?: PricingStaffEntry[];
  /** Level prices by service id, then level id, in minor units. */
  levelPrices?: Record<string, Record<string, number>>;
  /** Hourly (RANGE) services: their default length in minutes by id; the others are FIXED, 60 minutes. */
  hourly?: Record<string, number>;
  /** Ids of group services, priced by the seat. */
  groups?: string[];
  /** Guests on a resource by service id: peopleMax, peopleIncluded, extraPersonPrice (minor units). */
  people?: Record<string, { max: number; included?: number; extra?: number }>;
  /** Category id by service id; missing = uncategorized. */
  categories?: Record<string, string>;
  rules?: PricingRuleEntry[];
  /** Rounding step in minor units; 100 (1.00, the location default) when omitted. */
  roundingStep?: number;
  /** IANA zone; UTC when omitted. */
  timezone?: string;
  /** Scheduled price changes; none when omitted. */
  priceChanges?: PricingPriceChangeEntry[];
  /** Products the location sells; none when omitted. */
  products?: PricingProductEntry[];
}
