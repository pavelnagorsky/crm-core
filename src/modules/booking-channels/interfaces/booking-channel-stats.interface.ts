import { ChannelLocationBookings } from './channel-location-bookings.interface.js';

export interface BookingChannelStats {
  views: number;
  formOpens: number;
  branchSelects: number;
  bookings: number;
  /** Bookings by the location they were made at. */
  byLocation: ChannelLocationBookings[];
}
