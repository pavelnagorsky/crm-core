import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationClientDialogLink {
  type: StaffNotificationLinkType.CLIENT_DIALOG;
  locationId: string;
  chatId: string;
}
