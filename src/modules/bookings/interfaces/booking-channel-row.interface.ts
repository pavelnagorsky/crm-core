import { BookingChannel } from '../enums/booking-channel.enum.js';

/** Bookings made in a period, split by channel, by the maker and by the hour they were made at. */
export interface BookingChannelRow {
  channel: BookingChannel;
  /** The maker is a master of the visit. Meaningful for cabinet bookings only. */
  byOwnStaff: boolean;
  /** Made after 20:00 or on a weekend, by the location clock. */
  offHours: boolean;
  count: number;
  cancelled: number;
}
