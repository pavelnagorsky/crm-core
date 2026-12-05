import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** Abonements sold by the location that expire soon. */
export interface StaffNotificationAbonementsLink {
  type: StaffNotificationLinkType.ABONEMENTS_EXPIRING;
  locationId: string;
}
