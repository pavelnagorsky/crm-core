import { ChannelLocationLabel } from './channel-location-label.interface.js';

/** What `channelLocations` reads of a page or a widget. */
export interface ChannelWithLocations {
  location: ChannelLocationLabel;
  locations: { location: ChannelLocationLabel }[];
}
