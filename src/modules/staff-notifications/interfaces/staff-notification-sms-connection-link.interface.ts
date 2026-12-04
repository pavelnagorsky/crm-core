import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationSmsConnectionLink {
  type: StaffNotificationLinkType.SMS_CONNECTION;
  locationId: string;
}
