import { PromoCodeResult } from '../../pricing/engine/interfaces/promo-code-result.interface.js';
import { BookingWithItems } from './booking-with-items.interface.js';
import { PreparedBookingCreate } from './prepared-booking-create.interface.js';
import { ResolvedBookingClient } from './resolved-booking-client.interface.js';
import { ResolvedBookingItem } from './resolved-booking-item.interface.js';

/** The booking a creation would write now. */
export interface BookingCreateDraft
  extends
    Pick<
      PreparedBookingCreate,
      'locationId' | 'startAt' | 'endAt' | 'status' | 'notifyClient'
    >,
    Pick<
      BookingWithItems,
      | 'clientEmail'
      | 'clientPhone'
      | 'createdByUserId'
      | 'fromWaitlist'
      | 'groupSessionId'
    > {
  /** One found by the phone, not the typed name; id null: the phone is new. */
  client: ResolvedBookingClient;
  items: readonly ResolvedBookingItem[];
  /** Of the services, as `expectedTotal` of the request. */
  total: string;
  /** What the promo code did to the services; null without one. */
  promoCode: PromoCodeResult | null;
}
