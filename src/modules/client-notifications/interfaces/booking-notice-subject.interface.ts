import { BookingStatus } from '@prisma/client';
import { BookingNoticeContact } from './booking-notice-contact.interface.js';

/** A booking as the notice rules see it. */
export interface BookingNoticeSubject extends BookingNoticeContact {
  status: BookingStatus;
  notifyClient: boolean;
  groupSessionId: string | null;
  items: readonly { staffId: string }[];
}
