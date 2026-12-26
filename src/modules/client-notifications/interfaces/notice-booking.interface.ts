import { BookingChannel } from '@prisma/client';
import { NoticeBookingItem } from './notice-booking-item.interface.js';
import { SmsBooking } from './sms-booking.interface.js';

/** A booking as client emails and SMS about it need it, read when the event is handled. */
export interface NoticeBooking extends SmsBooking {
  /** When the visit ends for the client: without the preparation after the last service. */
  endAt: Date;
  /** Version of the booking when it was read: what a message describes is known by it. */
  version: number;
  channel: BookingChannel;
  clientEmail: string | null;
  notifyClient: boolean;
  groupSessionId: string | null;
  /** Booked from the waitlist, by staff too: the guest did not see the channel. */
  fromWaitlist: boolean;
  /** Null when nobody in the cabinet created it: from the waitlist, a seat freed up. */
  createdByUserId: string | null;
  /** The group session of the booking was cancelled, not the booking alone. */
  sessionCancelled: boolean;
  /** The abonement of the client pays for some of it. */
  byAbonement: boolean;
  items: NoticeBookingItem[];
}
