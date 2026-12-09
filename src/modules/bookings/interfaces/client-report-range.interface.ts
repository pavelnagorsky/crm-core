export interface ClientReportRange {
  brandId: string;
  /** Every location of the brand: a visit is a client's first or later by the whole brand's history. */
  brandLocationIds: string[];
  /** The locations the report counts visits at. */
  locationIds: string[];
  from: Date;
  to: Date;
  timezone: string;
}
