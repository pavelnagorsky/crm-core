import { StaffNotificationTopicSetting } from './staff-notification-topic-setting.interface.js';

/** A topic as the settings form sends it. */
export interface StaffNotificationTopicInput extends Omit<
  StaffNotificationTopicSetting,
  'telegram'
> {
  /** Without it or with null the saved value stays. */
  telegram?: boolean | null;
}
