import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';

/** Who a notification goes to before access and settings; the author of the event never gets it. */
export interface StaffNotificationAudience<TSource> {
  /** Accounts of the masters: the «Мои записи» subscription. */
  own?: (source: TSource) => string[];
  /** The «Все записи филиала» subscription takes it too. */
  toAll?: boolean;
  /** Instead of the subscriptions: everyone whose access passes, whatever their scope. */
  byAccess?: (access: BookingReadAccess) => boolean;
}
