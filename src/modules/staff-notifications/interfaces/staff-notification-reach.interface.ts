import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';

/** Who a definition can reach at all; the settings offer a topic by it. */
export interface StaffNotificationReach {
  /** Masters of the booking: «Мои записи»; needs some booking read. */
  own: boolean;
  /** The «Все записи филиала» subscription takes it too; needs `booking` read. */
  toAll: boolean;
  /**
   * Everyone whose access passes, whatever their scope (who can fix the SMS connection, who sees
   * the stock). Checked again at delivery.
   */
  byAccess: ((access: StaffNotificationAccess) => boolean) | null;
  /** Nobody of them wants the topic: the owners of the brand get it whatever their settings. */
  ownersWhenNobody: boolean;
  /** People the event names: whom «Мои» offers the topic to. */
  named: ((access: StaffNotificationAccess) => boolean) | null;
}
