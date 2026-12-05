import type { BookingStatus } from '@prisma/client';
import type { PaymentStatus } from '../../payments/enums/payment-status.enum.js';

export interface CalendarBookingView {
  id: string;
  entityId: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  staffId: string;
  staffName: string;
  clientName: string;
  clientPhone: string | null;
  /** The latest SMS of the booking failed, was not delivered or its fate is unknown. */
  smsProblem: boolean;
  serviceTitles: string[];
  /** An item of the card goes by an abonement. */
  hasAbonement: boolean;
  price: string;
  startAt: Date;
  endAt: Date;
}
