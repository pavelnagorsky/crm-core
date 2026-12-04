import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationStaffScheduleLink {
  type: StaffNotificationLinkType.STAFF_SCHEDULE;
  locationId: string;
  /** The master when the row is about exactly one (always for an own row): their «График» tab; null: the staff list. */
  staffId: string | null;
}
