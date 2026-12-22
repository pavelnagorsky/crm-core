/** How much of a section or an action the access covers in a location. */
export enum AccessReach {
  /** The whole section. */
  FULL = 'full',
  /** Only their own part: their bookings, shifts, pay. */
  OWN = 'own',
}
