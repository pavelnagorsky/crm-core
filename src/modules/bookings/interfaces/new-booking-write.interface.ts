import { GroupSession } from '@prisma/client';
import { BookingCreationRequest } from './booking-creation-request.interface.js';
import { BookingPhoneAdmission } from './booking-phone-admission.interface.js';
import { PreparedBookingCreate } from './prepared-booking-create.interface.js';
import { ResolvedBookingClient } from './resolved-booking-client.interface.js';
import { ResolvedBookingItem } from './resolved-booking-item.interface.js';

/** What BookingStore writes for a new booking, after the guards. */
export interface NewBookingWrite {
  prepared: PreparedBookingCreate;
  client: ResolvedBookingClient;
  items: ResolvedBookingItem[];
  /** The locked group session of a participant; null - a visit by appointment. */
  session: GroupSession | null;
  admission: BookingPhoneAdmission | null;
  /** Promo code the visit (services or products) applied, upper case; null when none. */
  promoCode: string | null;
  request: BookingCreationRequest | null;
}
