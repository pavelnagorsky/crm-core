import { StaffNotificationTopic } from '@prisma/client';

/** Every topic, in the order of the settings table. */
export const STAFF_NOTIFICATION_TOPICS = Object.values(
  StaffNotificationTopic,
) as StaffNotificationTopic[];
