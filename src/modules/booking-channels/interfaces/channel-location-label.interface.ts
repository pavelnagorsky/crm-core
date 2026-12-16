/** A location of a channel as the channel shows it. */
export interface ChannelLocationLabel {
  id: string;
  brandId: string;
  name: string;
  bookingSlug: string;
  city: string | null;
  addressLine: string | null;
}
