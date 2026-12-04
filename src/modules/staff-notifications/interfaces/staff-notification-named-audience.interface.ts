import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';

/** People the event names, e.g. who sent the invitation. */
export interface StaffNotificationNamedAudience<TSource, TEvent> {
  userIds: (source: TSource, event: TEvent) => string[];
  /** Whom «Мои» offers the topic to: who could be named. */
  offer: (access: StaffNotificationAccess) => boolean;
}
