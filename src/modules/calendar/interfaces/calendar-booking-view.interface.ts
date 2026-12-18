import type { BookingStatus } from '@prisma/client';
import type { PaymentStatus } from '../../payments/enums/payment-status.enum.js';

export interface CalendarBookingView {
  id: string;
  number: number;
  version: number;
  entityId: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  staffId: string;
  staffName: string;
  clientName: string;
  clientPhone: string | null;
  isNewClient: boolean;
  /** The client left a comment with the booking. */
  hasClientComment: boolean;
  /** Booked online (booking page or widget), not in the cabinet. */
  isOnline: boolean;
  /** The latest SMS of the booking failed, was not delivered or its fate is unknown. */
  smsProblem: boolean;
  /** Text lines of the card: «Маникюр», «Сауна · 2 ч · 6 человек» (groupLinesForText). */
  serviceLines: string[];
  /** The last line of the card when it is hourly: dragging the card's end extends it. */
  hourlyItemId: string | null;
  /** An item of the card goes by an abonement. */
  hasAbonement: boolean;
  /** People of the booking (docs/booking-party-api.md); the card stands in each master's column. */
  partySize: number;
  price: string;
  startAt: Date;
  endAt: Date;
}
