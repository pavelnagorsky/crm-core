import { ManualBookingItemDto } from '../dto/manual-booking-item.dto.js';

export interface BookingSelectionRequest {
  serviceId?: string;
  serviceIds?: string[];
  bundleId?: string | null;
  items?: ManualBookingItemDto[];
  /** People of an online selection or a bundle (docs/booking-party-api.md); 1 when missing. */
  partySize?: number;
}
