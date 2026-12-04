import { StaffNotificationEvent, StaffNotificationTopic } from '@prisma/client';

/** Every topic, in the order of the settings table. */
export const STAFF_NOTIFICATION_TOPICS = Object.values(
  StaffNotificationTopic,
) as StaffNotificationTopic[];

/** The settings row that switches an event on and off. */
export const STAFF_NOTIFICATION_EVENT_TOPIC: Record<
  StaffNotificationEvent,
  StaffNotificationTopic
> = {
  [StaffNotificationEvent.BOOKING_CREATED]: StaffNotificationTopic.NEW,
  [StaffNotificationEvent.BOOKING_REQUESTED]: StaffNotificationTopic.REQUESTED,
  [StaffNotificationEvent.BOOKING_CHANGED]: StaffNotificationTopic.CHANGED,
  [StaffNotificationEvent.BOOKING_CANCELLED]: StaffNotificationTopic.CANCELLED,
  [StaffNotificationEvent.BOOKING_UNASSIGNED]: StaffNotificationTopic.CANCELLED,
  [StaffNotificationEvent.BOOKING_CONFIRMED_BY_CLIENT]:
    StaffNotificationTopic.CLIENT_CONFIRMED,
  [StaffNotificationEvent.REVIEW_CREATED]: StaffNotificationTopic.REVIEW,
  [StaffNotificationEvent.SMS_FAILED]: StaffNotificationTopic.SMS_FAILED,
  [StaffNotificationEvent.SMS_SERVICE_FAILED]:
    StaffNotificationTopic.SMS_SERVICE,
  [StaffNotificationEvent.LOW_STOCK]: StaffNotificationTopic.LOW_STOCK,
};
