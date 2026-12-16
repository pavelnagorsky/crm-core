import { PublicChannelLocationView } from './public-channel-location-view.interface.js';

/** The published network page a location page belongs to. */
export interface PublicBookingNetworkView {
  slug: string;
  locations: PublicChannelLocationView[];
}
