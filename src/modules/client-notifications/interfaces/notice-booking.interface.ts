import { NoticeBookingItem } from './notice-booking-item.interface.js';
import { SmsBooking } from './sms-booking.interface.js';

/** A booking as client emails and SMS about it need it, read when the event is handled. */
export interface NoticeBooking extends SmsBooking {
  endAt: Date;
  clientEmail: string | null;
  notifyClient: boolean;
  cancellationReason: string | null;
  items: NoticeBookingItem[];
}
