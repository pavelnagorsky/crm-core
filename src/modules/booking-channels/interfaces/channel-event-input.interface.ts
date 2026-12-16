import { BookingChannelEvent } from '../enums/booking-channel-event.enum.js';

/** A public event of a channel with where the guest is. */
export interface ChannelEventInput {
  event: BookingChannelEvent;
  /** The location the guest is at, a member of the channel; absent at the root. */
  locationId?: string;
  /** The channel lists two or more locations: a network page or a widget with locations. */
  network: boolean;
  /** The page anchor or the widget's own location. */
  anchorId: string;
}
