import { StaffNotificationScope } from '@prisma/client';
import { StaffNotificationTopicSetting } from './staff-notification-topic-setting.interface.js';

export interface StaffNotificationSettingsView {
  scope: StaffNotificationScope;
  canChooseScope: boolean;
  emailAvailable: boolean;
  /** The person has the bot connected: without it the Telegram column does nothing. */
  telegramConnected: boolean;
  /** «Расписание на завтра» in Telegram; null: the person has no shifts here. */
  tomorrowSchedule: boolean | null;
  /** «Итоги дня» in Telegram; null: the person does not see the analytics of the location. */
  daySummary: boolean | null;
  /** «Итоги недели» by email; null: the person does not see the analytics of the location. */
  weekSummary: boolean | null;
  /** Only the topics the person can get, in the order of StaffNotificationTopic. */
  topics: StaffNotificationTopicSetting[];
}
