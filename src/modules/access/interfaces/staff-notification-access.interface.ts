/** What staff notifications a person may get in a location (or, for brand rows, in a brand). */
export interface StaffNotificationAccess {
  /** `booking` read: every booking; `booking.own` read: their own; null: no bookings. */
  bookings: 'ALL' | 'OWN' | null;
  /** `calendar.blocks` write: manages the closed time of the location. */
  manageBlocks: boolean;
  /** `booking` write: leads every booking of the location, answers its clients. */
  manageBookings: boolean;
  /** `location.settings` write: can fix the location's SMS connection. */
  manageSettings: boolean;
  /** `inventory` read: sees the stock of the location. */
  inventory: boolean;
  /** `loyalty` read: sees the gift certificates. */
  loyalty: boolean;
  /** `staff` write: can change the staff schedule. */
  staffSchedule: boolean;
  /** `access.staff`, `access.manager` or `access.owner` write: can invite people to the team. */
  manageTeam: boolean;
  /**
   * Master: an active staff member linked to their account in the location (for brand rows: in any
   * location of the brand). Only a master who sees every booking chooses between «Все записи
   * филиала» and «Только мои».
   */
  master: boolean;
  /** Owner of the brand. */
  owner: boolean;
  /** Locations where the person has any access, this one included. */
  locationCount: number;
}
