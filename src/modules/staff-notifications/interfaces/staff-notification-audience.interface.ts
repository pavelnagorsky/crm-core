import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import { StaffNotificationNamedAudience } from './staff-notification-named-audience.interface.js';

/**
 * Who a notification goes to before settings; the parts add up. The author of the event never
 * gets it unless the definition says `notifyActor`.
 */
export interface StaffNotificationAudience<TSource, TEvent> {
  /** Accounts of the masters: the «Мои записи» subscription; needs some booking read. */
  own?: (source: TSource, event: TEvent) => string[];
  /** The «Все записи филиала» subscription takes it too; needs `booking` read. */
  toAll?: boolean;
  /** Everyone whose access passes, whatever their scope. */
  byAccess?: (access: StaffNotificationAccess) => boolean;
  /** Nobody of them wants the topic: the owners of the brand get it whatever their settings. */
  ownersWhenNobody?: boolean;
  /** People the event names; any access where the row is shown. */
  named?: StaffNotificationNamedAudience<TSource, TEvent>;
}
