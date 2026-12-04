import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { StaffNoticeBookingSource } from '../interfaces/staff-notice-booking-source.interface.js';
import { StaffNotificationPlace } from '../interfaces/staff-notification-place.interface.js';
import { StaffNotificationSource } from '../interfaces/staff-notification-source.interface.js';
import type { StaffNoticeReader } from '../services/staff-notice-reader.service.js';

/** The client did it: by the link or on the booking page. */
export function byClientActor(event: DomainEventMessage): boolean {
  return event.actor.role === AuditActorRole.CLIENT;
}

/** The booking as of now; nothing for a deleted one. */
export async function liveBookingSource(
  bookingId: string,
  reader: StaffNoticeReader,
): Promise<StaffNoticeBookingSource | null> {
  const booking = await reader.booking(bookingId);
  if (!booking || booking.deleted) return null;
  return {
    locationId: booking.locationId,
    bookingId: booking.id,
    reviewId: null,
    booking,
  };
}

/** A notification about the location itself; nothing without one. */
export function locationSource(
  locationId: string | null,
): Promise<StaffNotificationSource | null> {
  return Promise.resolve(
    locationId ? { locationId, bookingId: null, reviewId: null } : null,
  );
}

/** A notification of a location, or of the whole brand when there is none. */
export function placeSource(
  locationId: string | null,
): Promise<StaffNotificationPlace> {
  return Promise.resolve({ locationId, bookingId: null, reviewId: null });
}
