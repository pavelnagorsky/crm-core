import { Prisma } from '@prisma/client';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingSummaryDay } from './booking-summary-day.interface.js';
import { BookingSummaryNextDay } from './booking-summary-next-day.interface.js';

export interface BookingSummary {
  statusCounts: { status: BookingStatus; count: number }[];
  count: number;
  servicesTotal: Prisma.Decimal;
  completedTotal: Prisma.Decimal;
  loadPercent: number | null;
  days: BookingSummaryDay[];
  nextDay: BookingSummaryNextDay | null;
}
