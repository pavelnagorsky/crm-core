import { StaffNotificationContent } from './staff-notification-content.interface.js';
import { StaffNotificationPlace } from './staff-notification-place.interface.js';
import { StaffNotificationViewer } from './staff-notification-viewer.interface.js';

/** What an event tells, before the recipients are known. */
export interface StaffNotificationDraft extends StaffNotificationPlace {
  /** Masters: the «Мои записи» subscription. */
  ownUserIds: string[];
  /** People the event names (the inviter). */
  namedUserIds: string[];
  /** The row of one recipient; null: nothing for them (none of their visits). */
  content(viewer: StaffNotificationViewer): StaffNotificationContent | null;
}
