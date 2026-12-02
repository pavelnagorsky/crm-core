import { Booking } from '@prisma/client';
import { ClientNoticeContact } from './client-notice-contact.interface.js';
import { ClientNoticeState } from './client-notice-state.interface.js';

/** What the client-notice rules read from a booking. */
export type ClientNoticeBooking = Pick<Booking, 'status' | 'notifyClient'> &
  ClientNoticeContact &
  ClientNoticeState;
