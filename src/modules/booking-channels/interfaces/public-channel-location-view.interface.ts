import { LocationPublicProfile } from '../../location/interfaces/location-public-profile.interface.js';

/** An open location of a channel for the location step, with its own published page path. */
export interface PublicChannelLocationView {
  location: Omit<LocationPublicProfile, 'brand' | 'hours'>;
  pagePath: string | null;
}
