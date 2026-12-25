import {
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import {
  STAFF_NOTIFICATION_TOPICS,
  STAFF_TELEGRAM_DEFAULT_TOPICS,
} from '../constants/staff-notification-topics.constants.js';
import { StaffNotificationPreferences } from '../interfaces/staff-notification-preferences.interface.js';

/**
 * Only a master who sees every booking of the location chooses between «Все записи филиала» and
 * «Только мои»; for everyone else the scope follows from their access.
 */
export function canChooseScope(
  access: Pick<StaffNotificationAccess, 'bookings' | 'master'> | null,
): boolean {
  return access?.bookings === 'ALL' && access.master;
}

/**
 * The scope of someone who does not choose: every booking of the location when they see them all
 * and are not a master, else their own ones.
 */
export function impliedScope(
  access: Pick<StaffNotificationAccess, 'bookings'> | null,
): StaffNotificationScope {
  return access?.bookings === 'ALL'
    ? StaffNotificationScope.ALL
    : StaffNotificationScope.OWN;
}

/**
 * Settings in force. Without a saved row: every booking with `booking` read, else own ones, all
 * topics in the bell and by email, and in Telegram those that cannot wait. The saved scope counts only for someone who chooses it (`canChooseScope`):
 * a non-master with `booking` read gets every booking whatever is saved, and without `booking` read
 * a saved «Все записи филиала» is limited to own bookings.
 */
export function staffNotificationPreferences(
  saved: StaffNotificationSettings | null,
  access: Pick<StaffNotificationAccess, 'bookings' | 'master'> | null,
): StaffNotificationPreferences {
  const scope = canChooseScope(access)
    ? (saved?.scope ?? StaffNotificationScope.ALL)
    : impliedScope(access);
  return {
    scope,
    inApp: saved ? saved.inApp : [...STAFF_NOTIFICATION_TOPICS],
    email: saved ? saved.email : [...STAFF_NOTIFICATION_TOPICS],
    telegram: saved ? saved.telegram : [...STAFF_TELEGRAM_DEFAULT_TOPICS],
    tomorrowSchedule: saved?.tomorrowSchedule ?? true,
    daySummary: saved?.daySummary ?? true,
    weekSummary: saved?.weekSummary ?? true,
  };
}

/** The topic comes at all: the bell, email or Telegram has it on; Telegram counts only when connected. */
export function wantsTopic(
  preferences: StaffNotificationPreferences,
  topic: StaffNotificationTopic,
  telegramConnected: boolean,
): boolean {
  return (
    preferences.inApp.includes(topic) ||
    preferences.email.includes(topic) ||
    (telegramConnected && preferences.telegram.includes(topic))
  );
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

export function wantsTelegram(
  preferences: StaffNotificationPreferences,
  topic: StaffNotificationTopic,
): boolean {
  return preferences.telegram.includes(topic);
}

/**
 * The settings with brand topics taken from `brand`: the person's latest saved row in the brand
 * (rows of one brand hold the same brand topics). Without one: the defaults.
 */
export function withBrandTopics(
  preferences: StaffNotificationPreferences,
  brand: StaffNotificationSettings | null,
  topics: ReadonlySet<StaffNotificationTopic>,
): StaffNotificationPreferences {
  const source = staffNotificationPreferences(brand, null);
  const merge = (
    current: StaffNotificationTopic[],
    from: StaffNotificationTopic[],
  ) => [
    ...current.filter((topic) => !topics.has(topic)),
    ...from.filter((topic) => topics.has(topic)),
  ];
  return {
    ...preferences,
    inApp: merge(preferences.inApp, source.inApp),
    email: merge(preferences.email, source.email),
    telegram: merge(preferences.telegram, source.telegram),
  };
}
