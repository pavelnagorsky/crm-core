import { PublicCatalogProduct } from '../../products/interfaces/public-catalog-product.interface.js';
import { BookingServiceCatalog } from '../../services/catalog/interfaces/booking-service-catalog.interface.js';
import { BookingStaff } from '../../staff/interfaces/booking-staff.interface.js';
import { PublicPromotionView } from '../../pricing/interfaces/public-promotion-view.interface.js';
import { BookingSetupPrices } from './booking-setup-prices.interface.js';

export interface BookingSetup {
  catalog: BookingServiceCatalog;
  /** The location holds group sessions and has an active group service. */
  hasGroupSessions: boolean;
  /** Nothing but group services to book: the page opens with the schedule. */
  onlyGroupServices: boolean;
  staff: BookingStaff[];
  products: PublicCatalogProduct[];
  /** False while the brand's subscription blocks online booking (plan section 6.2). */
  isOnlineBookingAvailable: boolean;
  /** Location.anyStaffEnabled: false means the client must choose a staff member. */
  anyStaffEnabled: boolean;
  /** Prices by catalog item and by staff member. */
  prices: BookingSetupPrices;
  /** Promotions shown online now or within the online booking window, without a code. */
  promotions: PublicPromotionView[];
  /** A promo code works online now or within the booking window. */
  hasPromoCodes: boolean;
}
