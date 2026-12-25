import { Prisma } from '@prisma/client';
import { PaymentSummary } from '../../payments/interfaces/payment-summary.interface.js';
import { BookingStatus } from '../enums/booking-status.enum.js';

/** A booking of a client in the history list. */
export interface ClientBookingHistoryRow {
  id: string;
  version: number;
  locationId: string;
  currency: string;
  startAt: Date;
  endAt: Date;
  status: BookingStatus;
  /** Service titles in the order of the booking. */
  services: string[];
  /** Names of the staff of the booking, each once. */
  staff: string[];
  /** Staff of the booking, for the access check of the caller. */
  staffIds: string[];
  /** Completed visits only. */
  payment: PaymentSummary | null;
  /** Services plus products sold in the visit. */
  amount: Prisma.Decimal;
  /** Products sold in the visit, part of `amount`; 0 unless completed. */
  products: Prisma.Decimal;
}
