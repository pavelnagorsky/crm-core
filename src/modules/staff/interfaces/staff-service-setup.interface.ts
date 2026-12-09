/** What the "services and prices" table of a staff member saves in one go. */
export interface StaffServiceSetup {
  /** Undefined keeps the level; null and the default level mean base prices. */
  priceLevelId?: string | null;
  /** The full set of services the member performs. */
  serviceIds: string[];
}
