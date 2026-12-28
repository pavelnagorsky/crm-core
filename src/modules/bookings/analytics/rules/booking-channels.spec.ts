import { BookingChannel } from '../../enums/booking-channel.enum.js';
import { BookingReportChannel } from '../../enums/booking-report-channel.enum.js';
import { bookingChannels } from './booking-channels.js';

const row = (
  channel: BookingChannel,
  count: number,
  extra: { byOwnStaff?: boolean; offHours?: boolean; cancelled?: number } = {},
) => ({
  channel,
  count,
  byOwnStaff: extra.byOwnStaff ?? false,
  offHours: extra.offHours ?? false,
  cancelled: extra.cancelled ?? 0,
});

describe('bookingChannels', () => {
  const channels = bookingChannels([
    row(BookingChannel.PUBLIC_PAGE, 6, { offHours: true, cancelled: 3 }),
    row(BookingChannel.PUBLIC_PAGE, 4),
    row(BookingChannel.MANUAL, 8),
    row(BookingChannel.MANUAL, 2, { byOwnStaff: true }),
  ]);

  it('lists every channel in a fixed order, empty ones with zeros', () => {
    expect(channels.rows.map((r) => r.channel)).toEqual([
      BookingReportChannel.PUBLIC_PAGE,
      BookingReportChannel.WIDGET,
      BookingReportChannel.BOT,
      BookingReportChannel.ADMIN,
      BookingReportChannel.STAFF,
    ]);
    expect(channels.rows[1]).toEqual({
      channel: BookingReportChannel.WIDGET,
      count: 0,
      sharePct: 0,
      cancelPct: 0,
    });
  });

  it('merges the rows of one channel and counts shares and cancellations', () => {
    expect(channels.rows[0]).toEqual({
      channel: BookingReportChannel.PUBLIC_PAGE,
      count: 10,
      sharePct: 50,
      cancelPct: 30,
    });
    expect(channels.rows[4].count).toBe(2);
  });

  it('counts the self-booked share of all and the off-hours share of online only', () => {
    expect(channels.selfBookedPct).toBe(50);
    expect(channels.onlineOffHoursPct).toBe(60);
  });

  it('is all zeros without bookings', () => {
    const empty = bookingChannels([]);
    expect(empty.selfBookedPct).toBe(0);
    expect(empty.onlineOffHoursPct).toBe(0);
  });
});
