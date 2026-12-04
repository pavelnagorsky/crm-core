import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';

/** Who a definition can reach at all; the settings offer a topic by it. */
export interface StaffNotificationReach {
  /** Masters of the booking: «Мои записи». */
  own: boolean;
  /** The «Все записи филиала» subscription takes it too. */
  toAll: boolean;
  /**
   * Instead of the subscriptions: everyone whose access passes, whatever their scope (who can fix
   * the SMS connection, who sees the stock). Checked again at delivery.
   */
  byAccess: ((access: BookingReadAccess) => boolean) | null;
}
