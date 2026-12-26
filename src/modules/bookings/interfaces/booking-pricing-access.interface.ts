import { TrustedBookingGuest } from './trusted-booking-guest.interface.js';

/** Who asks for a booking price preview. */
export interface BookingPricingAccess {
  /** A cabinet user who may book: channel ADMIN, clientId, discount choices and menus. */
  cabinet: boolean;
  /** Purchase prices of products as numbers: Read(INVENTORY). */
  canReadPurchaseCost?: boolean;
  /** Staff profile of a booking.own user: ranked first for "any staff" lines, as on creation. */
  ownStaffId?: string;
  /** Online: X-Phone-Token; abonements apply only when it confirms clientPhone. */
  phoneToken?: string;
  /** Online, from the bot of the salon: clientPhone is confirmed, abonements and bonuses open. */
  trusted?: Pick<TrustedBookingGuest, 'phone' | 'clientId'>;
}
