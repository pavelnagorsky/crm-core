import { BookingChannel } from '../enums/booking-channel.enum.js';
import { BookingReportChannel } from '../enums/booking-report-channel.enum.js';
import { LeadTimeBucket } from '../enums/lead-time-bucket.enum.js';

export const LEAD_TIME_BUCKETS: readonly LeadTimeBucket[] = [
  LeadTimeBucket.SAME_DAY,
  LeadTimeBucket.D1_2,
  LeadTimeBucket.D3_7,
  LeadTimeBucket.OVER_7,
];

/** What the report calls a channel of guests; null - made in the cabinet. */
const ONLINE_CHANNELS: Record<BookingChannel, BookingReportChannel | null> = {
  [BookingChannel.PUBLIC_PAGE]: BookingReportChannel.PUBLIC_PAGE,
  [BookingChannel.WIDGET]: BookingReportChannel.WIDGET,
  [BookingChannel.BOT]: BookingReportChannel.BOT,
  [BookingChannel.MANUAL]: null,
};

/** A cabinet booking is the master's own when the maker works on the visit, the administrator's otherwise. */
export function reportChannel(
  channel: BookingChannel,
  byOwnStaff: boolean,
): BookingReportChannel {
  return (
    ONLINE_CHANNELS[channel] ??
    (byOwnStaff ? BookingReportChannel.STAFF : BookingReportChannel.ADMIN)
  );
}

export function isOnline(channel: BookingReportChannel): boolean {
  return Object.values(ONLINE_CHANNELS).includes(channel);
}

export function leadTimeBucket(days: number): LeadTimeBucket {
  if (days <= 0) return LeadTimeBucket.SAME_DAY;
  if (days <= 2) return LeadTimeBucket.D1_2;
  if (days <= 7) return LeadTimeBucket.D3_7;
  return LeadTimeBucket.OVER_7;
}
