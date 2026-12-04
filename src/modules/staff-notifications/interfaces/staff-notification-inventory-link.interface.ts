import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationInventoryLink {
  type: StaffNotificationLinkType.INVENTORY_LOW_STOCK;
  locationId: string;
}
