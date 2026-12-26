import { BookingReportChannel } from '../../enums/booking-report-channel.enum.js';
import { BookingChannelRow } from '../../interfaces/booking-channel-row.interface.js';
import { isOnline, reportChannel } from '../../rules/booking-report.rules.js';
import { sharePct } from '../../../dashboard/rules/analytics-kpi.js';

export interface ChannelTotals {
  channel: BookingReportChannel;
  count: number;
  sharePct: number;
  cancelPct: number;
}

export interface BookingChannels {
  rows: ChannelTotals[];
  selfBookedPct: number;
  onlineOffHoursPct: number;
}

const CHANNELS: readonly BookingReportChannel[] = [
  BookingReportChannel.PUBLIC_PAGE,
  BookingReportChannel.WIDGET,
  BookingReportChannel.BOT,
  BookingReportChannel.ADMIN,
  BookingReportChannel.STAFF,
];

/** The report channels from the grouped rows; a channel without bookings is listed with zeros. */
export function bookingChannels(
  rows: readonly BookingChannelRow[],
): BookingChannels {
  const count = new Map<BookingReportChannel, number>();
  const cancelled = new Map<BookingReportChannel, number>();
  let online = 0;
  let onlineOffHours = 0;
  for (const row of rows) {
    const channel = reportChannel(row.channel, row.byOwnStaff);
    count.set(channel, (count.get(channel) ?? 0) + row.count);
    cancelled.set(channel, (cancelled.get(channel) ?? 0) + row.cancelled);
    if (isOnline(channel)) {
      online += row.count;
      if (row.offHours) onlineOffHours += row.count;
    }
  }
  const total = [...count.values()].reduce((sum, value) => sum + value, 0);
  return {
    rows: CHANNELS.map((channel) => ({
      channel,
      count: count.get(channel) ?? 0,
      sharePct: sharePct(count.get(channel) ?? 0, total),
      cancelPct: sharePct(cancelled.get(channel) ?? 0, count.get(channel) ?? 0),
    })),
    selfBookedPct: sharePct(online, total),
    onlineOffHoursPct: sharePct(onlineOffHours, online),
  };
}
