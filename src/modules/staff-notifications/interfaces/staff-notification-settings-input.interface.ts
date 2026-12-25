import { StaffNotificationScope } from '@prisma/client';
import { StaffNotificationTopicInput } from './staff-notification-topic-input.interface.js';

/** What a person saves in «Мои уведомления»; what is left out keeps its saved value. */
export interface StaffNotificationSettingsInput {
  scope?: StaffNotificationScope;
  topics: StaffNotificationTopicInput[];
  tomorrowSchedule?: boolean;
  daySummary?: boolean;
  weekSummary?: boolean;
}
