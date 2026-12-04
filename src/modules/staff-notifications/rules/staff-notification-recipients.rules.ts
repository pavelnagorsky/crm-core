import {
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';
import { StaffNotificationReach } from '../interfaces/staff-notification-reach.interface.js';
import { mayReceive } from './staff-notification-registry.rules.js';
import {
  staffNotificationPreferences,
  wantsTopic,
} from './staff-notification-settings.rules.js';

/**
 * Who gets a notification, once each: masters of the booking («Мои записи») and, when it goes
 * there, those subscribed to the whole location; or, for `byAccess`, everyone whose access lets
 * them act on it. Only people who see bookings there now, never the author, never someone who
 * switched the topic off in both channels.
 */
export function staffNotificationRecipients(
  reach: StaffNotificationReach,
  topic: StaffNotificationTopic,
  ownUserIds: readonly string[],
  actorUserId: string | null,
  readers: ReadonlyMap<string, BookingReadAccess>,
  settings: ReadonlyMap<string, StaffNotificationSettings>,
): string[] {
  const own = new Set(reach.own ? ownUserIds : []);
  const recipients: string[] = [];
  for (const [userId, access] of readers) {
    if (userId === actorUserId) continue;
    if (!mayReceive(reach, access)) continue;
    const preferences = staffNotificationPreferences(
      settings.get(userId) ?? null,
      access,
    );
    if (!wantsTopic(preferences, topic)) continue;
    if (
      reach.byAccess ||
      own.has(userId) ||
      (reach.toAll && preferences.scope === StaffNotificationScope.ALL)
    )
      recipients.push(userId);
  }
  return recipients;
}
