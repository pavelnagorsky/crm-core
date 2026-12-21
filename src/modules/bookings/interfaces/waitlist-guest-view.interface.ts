import { GroupWaitlistEntry } from '@prisma/client';
import { WaitlistGuestStatus } from '../enums/waitlist-guest-status.enum.js';
import { PublicVisitPrice } from './public-visit-price.interface.js';

/** The waitlist link of a guest, as the booking page shows it. */
export interface WaitlistGuestView {
  entry: GroupWaitlistEntry;
  status: WaitlistGuestStatus;
  /** Place in line while waiting. */
  position: number | null;
  startAt: Date;
  endAt: Date;
  timezone: string;
  serviceTitle: string;
  staffName: string;
  /** What the seats of the guest cost now. */
  price: PublicVisitPrice;
  /** The line books the guest by itself until then; null when it no longer does. */
  waitlistUntil: Date | null;
  /** The booking made from the line, moved or cancelled later too; null once deleted. */
  bookingId: string | null;
}
