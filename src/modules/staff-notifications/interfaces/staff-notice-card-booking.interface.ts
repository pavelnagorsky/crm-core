import { CancelledBy } from '@prisma/client';
import { ClientLateness } from '../../booking-lateness/interfaces/client-lateness.interface.js';
import { BookingStaffNoticeCardRow } from '../../bookings/interfaces/booking-staff-notice-card-row.interface.js';
import { StaffNoticeBooking } from './staff-notice-booking.interface.js';

/** A booking with its current state for its live card in Telegram. */
export interface StaffNoticeCardBooking extends StaffNoticeBooking {
  version: number;
  clientId: string | null;
  /** What the client wrote with the booking. */
  notes: string | null;
  phoneUnverified: boolean;
  cancelledBy: CancelledBy | null;
  cancellationReason: string | null;
  groupSessionId: string | null;
  clientPhone: string | null;
  internalNotes: string | null;
  total: BookingStaffNoticeCardRow['total'];
  steps: BookingStaffNoticeCardRow['steps'];
  late: ClientLateness | null;
}
