import { ChannelLocationLabel } from './channel-location-label.interface.js';

/** A member of a channel found by a branch address: `moved` when it is a former address of the member. */
export interface ChannelMemberMatch {
  location: ChannelLocationLabel;
  moved: boolean;
}
