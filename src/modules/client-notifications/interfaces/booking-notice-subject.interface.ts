import { BookingStatus } from '@prisma/client';
import { BookingNoticeContact } from './booking-notice-contact.interface.js';

/** A booking as the notice rules see it. */
export interface BookingNoticeSubject extends BookingNoticeContact {
  status: BookingStatus;
  notifyClient: boolean;
  groupSessionId: string | null;
  /** Booked from the waitlist of the group session, by staff too. */
  fromWaitlist: boolean;
  /** Null when nobody in the cabinet created it: the waitlist booked the guest by itself. */
  createdByUserId: string | null;
  items: readonly { staffId: string }[];
}
