import { StaffNotificationCursor } from '../interfaces/staff-notification-cursor.interface.js';

export function encodeStaffNotificationCursor(
  cursor: StaffNotificationCursor,
): string {
  return Buffer.from(
    `${cursor.deliveredAt.toISOString()}|${cursor.id}`,
    'utf8',
  ).toString('base64url');
}

/** Null for a cursor that is not ours. */
export function decodeStaffNotificationCursor(
  value: string,
): StaffNotificationCursor | null {
  const [iso, id, ...rest] = Buffer.from(value, 'base64url')
    .toString('utf8')
    .split('|');
  if (!iso || !id || rest.length) return null;
  const deliveredAt = new Date(iso);
  return Number.isNaN(deliveredAt.getTime()) ? null : { deliveredAt, id };
}
