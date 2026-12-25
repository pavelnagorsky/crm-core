import { StaffNotificationTopic } from '@prisma/client';

export interface StaffNotificationTopicSetting {
  topic: StaffNotificationTopic;
  inApp: boolean;
  /** Null: the topic has no email. */
  email: boolean | null;
  telegram: boolean;
}
