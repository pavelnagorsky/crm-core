import { ChannelLocationLabel } from '../interfaces/channel-location-label.interface.js';
import { ChannelWithLocations } from '../interfaces/channel-with-locations.interface.js';

/** The active locations of a channel in order; a channel without members is its anchor alone. */
export function channelLocations(channel: ChannelWithLocations): ChannelLocationLabel[] {
  return channel.locations.length > 0
    ? channel.locations.map((member) => member.location)
    : [channel.location];
}

export function channelLocationIds(channel: ChannelWithLocations): string[] {
  return channelLocations(channel).map((location) => location.id);
}
