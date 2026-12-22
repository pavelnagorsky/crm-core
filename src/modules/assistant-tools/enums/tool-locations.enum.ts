/** How many locations one call works with. */
export enum ToolLocations {
  /** One location: `location_id`, or the only location of the connection. */
  ONE = 'one',
  /**
   * Several at once (get_context, the overview report): the permissions must hold in at least one connected location
   * or in the brand, and the executor passes the locations where they hold as `readableLocationIds`.
   */
  MANY = 'many',
}
