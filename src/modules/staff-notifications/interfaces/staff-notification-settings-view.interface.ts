import { StaffNotificationScope } from '@prisma/client';
import { StaffNotificationTopicSetting } from './staff-notification-topic-setting.interface.js';

export interface StaffNotificationSettingsView {
  scope: StaffNotificationScope;
  canChooseScope: boolean;
  canManageSms: boolean;
  canSeeInventory: boolean;
  emailAvailable: boolean;
  topics: StaffNotificationTopicSetting[];
}
