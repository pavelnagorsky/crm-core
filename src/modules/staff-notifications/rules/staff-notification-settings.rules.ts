import {
  StaffNotificationEvent,
  StaffNotificationScope,
  StaffNotificationSettings,
} from '@prisma/client';
import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';
import {
  STAFF_NOTIFICATION_EVENT_TOPIC,
  STAFF_NOTIFICATION_TOPICS,
} from '../constants/staff-notification-topics.constants.js';
import { StaffNotificationPreferences } from '../interfaces/staff-notification-preferences.interface.js';

/**
 * Settings in force. Without a saved row: every booking with `booking` read, else own ones, all
 * topics in both channels. A saved «Все записи филиала» is limited to own bookings while the
 * person has no `booking` read.
 */
export function staffNotificationPreferences(
  saved: StaffNotificationSettings | null,
  access: Pick<BookingReadAccess, 'all'>,
): StaffNotificationPreferences {
  const scope =
    access.all &&
    (saved?.scope ?? StaffNotificationScope.ALL) === StaffNotificationScope.ALL
      ? StaffNotificationScope.ALL
      : StaffNotificationScope.OWN;
  return {
    scope,
    inApp: saved ? saved.inApp : [...STAFF_NOTIFICATION_TOPICS],
    email: saved ? saved.email : [...STAFF_NOTIFICATION_TOPICS],
  };
}

/** The event comes at all: the bell or email has its topic on. */
export function wantsEvent(
  preferences: StaffNotificationPreferences,
  event: StaffNotificationEvent,
): boolean {
  const topic = STAFF_NOTIFICATION_EVENT_TOPIC[event];
  return preferences.inApp.includes(topic) || preferences.email.includes(topic);
}

/** The bell shows the event: its topic is on in the bell column. */
export function wantsInApp(
  preferences: StaffNotificationPreferences,
  event: StaffNotificationEvent,
): boolean {
  return preferences.inApp.includes(STAFF_NOTIFICATION_EVENT_TOPIC[event]);
}

export function wantsEmail(
  preferences: StaffNotificationPreferences,
  event: StaffNotificationEvent,
): boolean {
  return preferences.email.includes(STAFF_NOTIFICATION_EVENT_TOPIC[event]);
}
