import { BookingStatus } from '@prisma/client';
import { BookingNoticeContact } from './booking-notice-contact.interface.js';

/** A booking as the notice rules see it. */
export interface BookingNoticeSubject extends BookingNoticeContact {
  status: BookingStatus;
  notifyClient: boolean;
  groupSessionId: string | null;
  /** Booked from the waitlist of the group session. */
  fromWaitlist: boolean;
  items: readonly { staffId: string }[];
}
