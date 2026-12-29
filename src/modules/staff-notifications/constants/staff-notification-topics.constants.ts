import { StaffNotificationTopic } from '@prisma/client';

/** Every topic, in the order of the settings table. */
export const STAFF_NOTIFICATION_TOPICS = Object.values(
  StaffNotificationTopic,
) as StaffNotificationTopic[];

/** Topics on in Telegram until the person changes them: what cannot wait. Equals the database default. */
export const STAFF_TELEGRAM_DEFAULT_TOPICS: readonly StaffNotificationTopic[] =
  [
    StaffNotificationTopic.NEW,
    StaffNotificationTopic.REQUESTED,
    StaffNotificationTopic.REQUESTS_UNANSWERED,
    StaffNotificationTopic.CHANGED,
    StaffNotificationTopic.CANCELLED,
    StaffNotificationTopic.REVIEW,
    StaffNotificationTopic.SMS_FAILED,
    StaffNotificationTopic.SMS_SERVICE,
    StaffNotificationTopic.SMS_BALANCE,
    StaffNotificationTopic.SUBSCRIPTION,
    StaffNotificationTopic.CLIENT_WAITING,
    StaffNotificationTopic.TIME_CLOSED,
  ];
