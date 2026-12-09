import { BookingChannel } from '../enums/booking-channel.enum.js';
import { BookingReportChannel } from '../enums/booking-report-channel.enum.js';
import { LeadTimeBucket } from '../enums/lead-time-bucket.enum.js';
import { isOnline, leadTimeBucket, reportChannel } from './booking-report.rules.js';

describe('booking report rules', () => {
  it('splits cabinet bookings by whether the maker works on the visit', () => {
    expect(reportChannel(BookingChannel.MANUAL, true)).toBe(BookingReportChannel.STAFF);
    expect(reportChannel(BookingChannel.MANUAL, false)).toBe(BookingReportChannel.ADMIN);
  });

  it('keeps online channels as they are, whoever "made" them', () => {
    expect(reportChannel(BookingChannel.PUBLIC_PAGE, true)).toBe(BookingReportChannel.PUBLIC_PAGE);
    expect(reportChannel(BookingChannel.WIDGET, false)).toBe(BookingReportChannel.WIDGET);
    expect(isOnline(BookingReportChannel.WIDGET)).toBe(true);
    expect(isOnline(BookingReportChannel.STAFF)).toBe(false);
  });

  it('puts a lead time into its bucket at the edges', () => {
    expect(leadTimeBucket(-3)).toBe(LeadTimeBucket.SAME_DAY);
    expect(leadTimeBucket(0)).toBe(LeadTimeBucket.SAME_DAY);
    expect(leadTimeBucket(1)).toBe(LeadTimeBucket.D1_2);
    expect(leadTimeBucket(2)).toBe(LeadTimeBucket.D1_2);
    expect(leadTimeBucket(3)).toBe(LeadTimeBucket.D3_7);
    expect(leadTimeBucket(7)).toBe(LeadTimeBucket.D3_7);
    expect(leadTimeBucket(8)).toBe(LeadTimeBucket.OVER_7);
  });
});
