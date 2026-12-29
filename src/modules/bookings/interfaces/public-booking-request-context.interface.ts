import { BookingInsertedHook } from './booking-inserted-hook.type.js';
import { TrustedBookingGuest } from './trusted-booking-guest.interface.js';

export interface PublicBookingRequestContext {
  ip: string;
  origin?: string;
  /** X-Phone-Token of the guest: opens the abonements of the booking phone. */
  phoneToken?: string;
  trusted?: TrustedBookingGuest;
  onInserted?: BookingInsertedHook;
}
