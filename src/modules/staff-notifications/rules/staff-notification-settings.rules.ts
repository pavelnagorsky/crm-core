import {
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';
import { STAFF_NOTIFICATION_TOPICS } from '../constants/staff-notification-topics.constants.js';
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

/** The topic comes at all: the bell or email has it on. */
export function wantsTopic(
  preferences: StaffNotificationPreferences,
  topic: StaffNotificationTopic,
): boolean {
  return preferences.inApp.includes(topic) || preferences.email.includes(topic);
}

/** The bell shows the topic. */
export function wantsInApp(
  preferences: StaffNotificationPreferences,
  topic: StaffNotificationTopic,
): boolean {
  return preferences.inApp.includes(topic);
}

export function wantsEmail(
  preferences: StaffNotificationPreferences,
  topic: StaffNotificationTopic,
): boolean {
  return preferences.email.includes(topic);
}
