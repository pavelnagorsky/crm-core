import {
  StaffNotificationEvent,
  StaffNotificationScope,
  StaffNotificationSettings,
} from '@prisma/client';
import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';
import { StaffNotificationAudience } from '../interfaces/staff-notification-audience.interface.js';
import {
  staffNotificationPreferences,
  wantsEvent,
} from './staff-notification-settings.rules.js';

/**
 * Who gets an event, once each: masters of the booking («Мои записи») and, when the event goes
 * there, those subscribed to the whole location. A broken SMS service and low stock go to everyone
 * whose access lets them act on it instead. Only people who see bookings there now, never the
 * author, never someone who switched the event off in both channels.
 */
export function staffNotificationRecipients(
  event: StaffNotificationEvent,
  audience: StaffNotificationAudience,
  readers: ReadonlyMap<string, BookingReadAccess>,
  settings: ReadonlyMap<string, StaffNotificationSettings>,
): string[] {
  const own = new Set(audience.ownUserIds);
  const recipients: string[] = [];
  for (const [userId, access] of readers) {
    if (userId === audience.actorUserId) continue;
    if (!mayReceive(event, access)) continue;
    const preferences = staffNotificationPreferences(
      settings.get(userId) ?? null,
      access,
    );
    if (!wantsEvent(preferences, event)) continue;
    if (
      audience.byAccess ||
      own.has(userId) ||
      (audience.toAll && preferences.scope === StaffNotificationScope.ALL)
    )
      recipients.push(userId);
  }
  return recipients;
}

/**
 * The person's access still lets them act on the event: an SMS service breakdown needs
 * `location.settings` write, low stock needs `inventory` read.
 */
export function mayReceive(
  event: StaffNotificationEvent,
  access: Pick<BookingReadAccess, 'manageSettings' | 'inventory'>,
): boolean {
  if (event === StaffNotificationEvent.SMS_SERVICE_FAILED)
    return access.manageSettings;
  if (event === StaffNotificationEvent.LOW_STOCK) return access.inventory;
  return true;
}
