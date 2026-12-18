import { ServiceDurationDto } from '../../calendar/dto/service-duration.dto.js';
import { ManualBookingItemDto } from '../dto/manual-booking-item.dto.js';

export interface BookingSelectionRequest {
  serviceId?: string;
  serviceIds?: string[];
  bundleId?: string | null;
  items?: ManualBookingItemDto[];
  /** People of an online selection or a bundle (docs/booking-party-api.md); 1 when missing. */
  partySize?: number;
  /** Lengths of hourly services of a selection by services (docs/resources-rental-tech.md, 8.6). */
  durations?: ServiceDurationDto[];
}
