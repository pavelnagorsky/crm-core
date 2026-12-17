import { ManualBookingItemDto } from '../dto/manual-booking-item.dto.js';

export interface BookingSelectionRequest {
  serviceId?: string;
  serviceIds?: string[];
  bundleId?: string | null;
  items?: ManualBookingItemDto[];
}
