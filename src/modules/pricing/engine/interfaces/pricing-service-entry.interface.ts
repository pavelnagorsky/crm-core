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
  /** A group service: its line is priced by the seat (never part of a bundle). */
  group: boolean;
  /** Guests on a resource (docs/resources-rental-tech.md, 6); null - one guest. */
  peopleMax: number | null;
  /** Guests in the price; null - all up to peopleMax. */
  peopleIncluded: number | null;
  /** Per guest over the included ones: per hour (RANGE) or per visit (FIXED); null - none. */
  extraPersonPrice: number | null;
}
