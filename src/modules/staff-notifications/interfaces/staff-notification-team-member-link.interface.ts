import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationTeamMemberLink {
  type: StaffNotificationLinkType.TEAM_MEMBER;
  /** Null: access to the whole brand. */
  locationId: string | null;
  userId: string;
}
