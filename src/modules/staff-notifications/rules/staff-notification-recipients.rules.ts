import {
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import { StaffNotificationReach } from '../interfaces/staff-notification-reach.interface.js';
import { StaffNotificationViewer } from '../interfaces/staff-notification-viewer.interface.js';
import {
  staffNotificationPreferences,
  wantsTopic,
} from './staff-notification-settings.rules.js';

/**
 * Who gets a notification, once each, and whether whole: everyone whose access passes (`byAccess`)
 * and those subscribed to the whole location (`toAll`) get it whole; masters (`own`) and people
 * the event names (`named`) get their part. Masters need some booking read now, the location
 * subscription needs `booking` read. Never the author (unless the definition says so), never
 * someone who switched the topic off everywhere; Telegram counts only when connected. With `ownersWhenNobody` the owners
 * get what nobody else would.
 */
export function staffNotificationRecipients(input: {
  reach: StaffNotificationReach;
  topic: StaffNotificationTopic;
  ownUserIds: readonly string[];
  namedUserIds: readonly string[];
  /** Null: the author gets it too. */
  actorUserId: string | null;
  readers: ReadonlyMap<string, StaffNotificationAccess>;
  settings: ReadonlyMap<string, StaffNotificationSettings>;
  /** People with the Telegram bot connected. */
  telegram: { has(userId: string): boolean };
}): StaffNotificationViewer[] {
  const { reach } = input;
  const own = new Set(reach.own ? input.ownUserIds : []);
  const named = new Set(reach.named ? input.namedUserIds : []);
  const recipients: StaffNotificationViewer[] = [];
  for (const [userId, access] of input.readers) {
    if (userId === input.actorUserId) continue;
    const preferences = staffNotificationPreferences(
      input.settings.get(userId) ?? null,
      access,
    );
    if (!wantsTopic(preferences, input.topic, input.telegram.has(userId)))
      continue;
    const whole =
      (reach.byAccess?.(access) ?? false) ||
      (reach.toAll && preferences.scope === StaffNotificationScope.ALL);
    const part =
      (own.has(userId) && access.bookings !== null) || named.has(userId);
    if (whole || part) recipients.push({ userId, whole });
  }
  if (recipients.length || !reach.ownersWhenNobody) return recipients;
  return [...input.readers]
    .filter(([userId, { owner }]) => owner && userId !== input.actorUserId)
    .map(([userId]) => ({ userId, whole: true }));
}
