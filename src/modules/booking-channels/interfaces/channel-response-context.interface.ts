import { BookingChannelStats } from './booking-channel-stats.interface.js';

/** What a cabinet response of a channel needs besides the channel. */
export interface ChannelResponseContext {
  stats?: BookingChannelStats;
  /** Paths of own published pages by location id. */
  pagePaths: ReadonlyMap<string, string>;
  /** Locations whose bookings the reader may see in `stats.byLocation`. */
  readable: ReadonlySet<string>;
}
