import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationReviewsLink {
  type: StaffNotificationLinkType.REVIEWS;
  locationId: string;
}
