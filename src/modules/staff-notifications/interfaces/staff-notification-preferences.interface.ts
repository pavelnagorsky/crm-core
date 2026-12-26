import { StaffNotificationScope, StaffNotificationTopic } from '@prisma/client';

/** Settings in force: the saved ones limited by current access, or the defaults. */
export interface StaffNotificationPreferences {
  scope: StaffNotificationScope;
  inApp: StaffNotificationTopic[];
  email: StaffNotificationTopic[];
  telegram: StaffNotificationTopic[];
  tomorrowSchedule: boolean;
  daySummary: boolean;
  weekSummary: boolean;
}
