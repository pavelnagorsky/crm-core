/** Catalog service as the engine prices it. Money is in integer minor units. */
export interface PricingServiceEntry {
  id: string;
  /** Category for rule targets; null when uncategorized. */
  categoryId: string | null;
  /** Base price: the price of the default level; of an hour for an hourly service. */
  price: number;
  /** RANGE: the price is per hour and a line has its own length (docs/resources-rental-tech.md, 5). */
  hourly: boolean;
  /** FIXED - the visit length; RANGE - the default length of a line. */
  durationMinutes: number;
  /** Price by non-default level id; a missing level costs the base price. */
  levelPrices: Record<string, number>;
}
