import { StaffNotificationPlace } from './staff-notification-place.interface.js';

/** What a notification of a location is made from: at least where it happened. */
export interface StaffNotificationSource extends StaffNotificationPlace {
  locationId: string;
}
