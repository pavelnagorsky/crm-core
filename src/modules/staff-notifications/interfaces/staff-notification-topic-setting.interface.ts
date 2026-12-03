import { StaffNotificationTopic } from '@prisma/client';

export interface StaffNotificationTopicSetting {
  topic: StaffNotificationTopic;
  inApp: boolean;
  email: boolean;
}
