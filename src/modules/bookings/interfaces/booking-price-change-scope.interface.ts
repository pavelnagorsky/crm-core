/** Which bookings a price change reaches: visits from `from` on with these services or bundles. */
export interface BookingPriceChangeScope {
  locationId: string;
  from: Date;
  serviceIds: readonly string[];
  bundleIds: readonly string[];
}
