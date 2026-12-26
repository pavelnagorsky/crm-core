import { BookingStatus } from '@prisma/client';
import { TermForms } from '../../location/terms/interfaces/term-forms.interface.js';
import { StaffNoticeBookingItem } from './staff-notice-booking-item.interface.js';

/** A booking as staff notifications read it; deleted ones too. */
export interface StaffNoticeBooking {
  id: string;
  locationId: string;
  status: BookingStatus;
  deleted: boolean;
  /** The client made it in the Telegram bot of the business. */
  viaBot: boolean;
  startAt: Date;
  endAt: Date;
  clientFirstName: string;
  clientLastName: string;
  /** The word of the location for a resource: «Пул · 2 ч · 2 стола». */
  resourceTerm: TermForms;
  items: StaffNoticeBookingItem[];
}
