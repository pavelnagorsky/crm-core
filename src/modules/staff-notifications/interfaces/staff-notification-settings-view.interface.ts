import { StaffNotificationScope } from '@prisma/client';
import { StaffNotificationTopicSetting } from './staff-notification-topic-setting.interface.js';

export interface StaffNotificationSettingsView {
  scope: StaffNotificationScope;
  canChooseScope: boolean;
  emailAvailable: boolean;
  /** Only the topics the person can get, in the order of StaffNotificationTopic. */
  topics: StaffNotificationTopicSetting[];
}
