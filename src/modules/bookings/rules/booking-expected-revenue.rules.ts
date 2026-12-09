import { BookingItem, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { servicesTotal } from './booking-services-total.rules.js';

/**
 * Expected revenue of the working screens (overview, bookings list, calendar day totals): what
 * the services of the visits cost, without cancelled visits and no-shows. Analytics revenue is a
 * different rule (completed visits, products, loyalty) in `AnalyticsRevenueService`.
 */
export const EXPECTED_REVENUE_BOOKING_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
];

export function countsInExpectedRevenue(status: `${BookingStatus}`): boolean {
  return (EXPECTED_REVENUE_BOOKING_STATUSES as readonly string[]).includes(
    status,
  );
}

/** Expected revenue of the given visits: services of those that count, by `servicesTotal`. */
export function expectedRevenue(
  bookings: readonly {
    status: `${BookingStatus}`;
    items: readonly Pick<BookingItem, 'customPrice' | 'chargedPrice'>[];
  }[],
): Prisma.Decimal {
  return bookings.reduce(
    (sum, booking) =>
      countsInExpectedRevenue(booking.status)
        ? sum.plus(servicesTotal(booking.items))
        : sum,
    MoneyUtils.decimal(0),
  );
}
