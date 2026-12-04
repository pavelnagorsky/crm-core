import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** Certificates sold by the location that expire soon. */
export interface StaffNotificationCertificatesLink {
  type: StaffNotificationLinkType.CERTIFICATES_EXPIRING;
  locationId: string;
}
