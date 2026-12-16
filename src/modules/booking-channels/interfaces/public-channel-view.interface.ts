import { BookingSetupResponseDto } from '../../bookings/dto/booking-setup-response.dto.js';
import { LocationPublicProfile } from '../../location/interfaces/location-public-profile.interface.js';
import { LocationReviewsOverviewDto } from '../../reviews/dto/location-reviews-overview.dto.js';
import { PublicBookingNetworkView } from './public-booking-network-view.interface.js';
import { PublicChannelLocationView } from './public-channel-location-view.interface.js';

/** What a public page or widget response shows besides the channel itself. */
export interface PublicChannelView {
  /** The location of the form: the page or widget location, a member, the anchor of a network root. */
  location: LocationPublicProfile;
  /** Null at the root of a network page. */
  setup: BookingSetupResponseDto | null;
  reviews: LocationReviewsOverviewDto | null;
  /** Open locations of a network channel in order; null for a channel of one location. */
  locations: PublicChannelLocationView[] | null;
  /** A location page: the published network page of its brand with it; null otherwise. */
  network: PublicBookingNetworkView | null;
  bonusProgramEnabled: boolean;
}
