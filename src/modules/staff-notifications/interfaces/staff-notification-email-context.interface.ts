import { StaffNotificationKind } from '@prisma/client';
import { StaffNotificationData } from './staff-notification-data.type.js';
import { StaffNotificationLink } from './staff-notification-link.type.js';

/** What an email of a delivered notification is built from. */
export interface StaffNotificationEmailContext {
  kind: StaffNotificationKind;
  byClient: boolean;
  data: StaffNotificationData;
  link: StaffNotificationLink;
  locationId: string;
  brandId: string;
  recipientEmail: string;
  recipientFirstName: string | null;
  /** Named when the recipient sees bookings in more than one location. */
  locationName: string | null;
  timezone: string;
  /** The location's word for a resource, capitalized: «Стол». */
  resourceLabel: string;
  frontendDomain: string;
}
