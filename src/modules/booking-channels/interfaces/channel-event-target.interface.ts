import { BookingChannelEvent } from '../enums/booking-channel-event.enum.js';
import { ChannelTotalField } from '../enums/channel-total-field.enum.js';

/** Where a public channel event is counted. */
export interface ChannelEventTarget {
  /** The channel total it adds to; null for funnel steps. */
  total: ChannelTotalField | null;
  /** The location and event of the hourly traffic stats; null when they get nothing. */
  traffic: { locationId: string; event: BookingChannelEvent } | null;
}
