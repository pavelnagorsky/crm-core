import { BookingStatus } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { bookingsBuckets } from './bookings-buckets.js';

const day = (n: number) => new Date(Date.UTC(2026, 10, n));
const row = (n: number, status: BookingStatus, count: number, revenue: string) => ({
  bucket: day(n),
  status,
  count,
  revenue: MoneyUtils.decimal(revenue),
  duration: 0,
});

describe('bookingsBuckets', () => {
  const buckets = bookingsBuckets(
    [day(1), day(2)],
    [
      row(1, BookingStatus.COMPLETED, 3, '90'),
      row(1, BookingStatus.CANCELLED, 1, '30'),
      row(2, BookingStatus.PENDING, 2, '0'),
      row(2, BookingStatus.CONFIRMED, 1, '60'),
      row(2, BookingStatus.NO_SHOW, 1, '25.50'),
    ],
  );

  it('counts every status in the total', () => {
    expect(buckets.total).toEqual([4, 4]);
  });

  it('puts pending and confirmed together as upcoming', () => {
    expect(buckets.upcoming).toEqual([0, 3]);
    expect(buckets.completed).toEqual([3, 0]);
    expect(buckets.cancelled).toEqual([1, 0]);
    expect(buckets.noShow).toEqual([0, 1]);
  });

  it('adds up the price of cancelled and no-show bookings as lost money', () => {
    expect(buckets.lostRevenue).toEqual([30, 25.5]);
  });
});
