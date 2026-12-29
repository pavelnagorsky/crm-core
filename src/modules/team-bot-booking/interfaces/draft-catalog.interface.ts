import { BookingServiceCatalog } from '../../services/catalog/interfaces/booking-service-catalog.interface.js';
import { BookingStaff } from '../../staff/interfaces/booking-staff.interface.js';

/** What can be booked by buttons: services for one client that somebody performs. */
export interface DraftCatalog {
  services: BookingServiceCatalog['services'];
  categories: Pick<
    BookingServiceCatalog['categories'][number],
    'id' | 'name'
  >[];
  staff: BookingStaff[];
}
