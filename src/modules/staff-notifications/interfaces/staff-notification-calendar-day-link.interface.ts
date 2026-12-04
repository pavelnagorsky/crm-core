import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationCalendarDayLink {
  type: StaffNotificationLinkType.CALENDAR_DAY;
  locationId: string;
  /** Location calendar day, `YYYY-MM-DD`. */
  day: string;
}
