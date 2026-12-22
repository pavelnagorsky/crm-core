import { Location } from '@prisma/client';

/** Days find_free_slots looks at, and the caller's own staff profile when they read only their own bookings. */
export interface SlotWindow {
  location: Location;
  /** First day YYYY-MM-DD, inclusive. */
  from: string;
  /** Last day YYYY-MM-DD, inclusive. */
  to: string;
  ownStaffId: string | undefined;
}
