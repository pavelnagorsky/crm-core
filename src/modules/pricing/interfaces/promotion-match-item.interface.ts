import { BookingChannel, Prisma } from '@prisma/client';

/** A booked item of the past, to count what a draft promotion would have matched. */
export interface PromotionMatchItem {
  bookingId: string;
  serviceId: string;
  staffId: string;
  bundleId: string | null;
  /** Start of the visit (the booking). */
  visitStartAt: Date;
  /** Start of the item: an hourly line is matched over [lineStartAt, + serviceDuration). */
  lineStartAt: Date;
  /** Service time of the item without the buffer, minutes (minDurationMinutes). */
  serviceDuration: number;
  channel: BookingChannel;
  listPrice: Prisma.Decimal;
}
