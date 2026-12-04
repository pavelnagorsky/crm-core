/** What a user may see of bookings in a location. */
export interface BookingReadAccess {
  /** `booking` read: every booking of the location; otherwise only their own (`booking.own`). */
  all: boolean;
  /** `location.settings` write: can fix the location's SMS connection. */
  manageSettings: boolean;
  /** `inventory` read: sees the stock of the location, gets low stock notices. */
  inventory: boolean;
  /** Locations where the user sees bookings, this one included. */
  locationCount: number;
}
