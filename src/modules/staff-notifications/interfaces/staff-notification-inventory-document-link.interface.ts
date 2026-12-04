import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationInventoryDocumentLink {
  type: StaffNotificationLinkType.INVENTORY_DOCUMENT;
  locationId: string;
  documentId: string;
}
