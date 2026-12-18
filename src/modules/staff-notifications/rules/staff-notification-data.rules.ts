import { StaffKind } from '@prisma/client';
import { groupLinesForText } from '../../bookings/rules/booking-lines-text.rules.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNotificationBookingData } from '../interfaces/staff-notification-booking-data.interface.js';
import { StaffNotificationBookingKind } from '../interfaces/staff-notification-booking-kind.type.js';
import { StaffNotificationBookingLink } from '../interfaces/staff-notification-booking-link.interface.js';

/** «Анна К.»: the first name and the initial of the last name, no full name in notifications. */
export function shortClientName(
  firstName: string | null,
  lastName: string | null,
): string | null {
  const first = firstName?.trim() ?? '';
  const initial = Array.from(lastName?.trim() ?? '')[0];
  const name = [first, initial ? `${initial.toUpperCase()}.` : '']
    .filter(Boolean)
    .join(' ');
  return name || null;
}

/** The visit as a notification shows it, as of now. */
export function visitFields(booking: StaffNoticeBooking): {
  clientName: string | null;
  serviceTitle: string | null;
  staffName: string | null;
  resourceName: string | null;
  startAt: string;
  endAt: string;
} {
  return {
    clientName: shortClientName(
      booking.clientFirstName,
      booking.clientLastName,
    ),
    // A company «Маникюр · 2 человека», tables «Пул · 2 ч · 2 стола».
    serviceTitle:
      groupLinesForText(booking.items, booking.resourceTerm).join(', ') ||
      null,
    staffName: kindNames(booking, StaffKind.PERSON),
    resourceName: kindNames(booking, StaffKind.RESOURCE),
    startAt: booking.startAt.toISOString(),
    endAt: booking.endAt.toISOString(),
  };
}

export function bookingData(
  kind: StaffNotificationBookingKind,
  booking: StaffNoticeBooking,
  previousStartAt: Date | string | null = null,
): StaffNotificationBookingData {
  return {
    kind,
    ...visitFields(booking),
    previousStartAt:
      previousStartAt === null ? null : new Date(previousStartAt).toISOString(),
  };
}

export function bookingLink(
  locationId: string,
  bookingId: string,
): StaffNotificationBookingLink {
  return { type: StaffNotificationLinkType.BOOKING, locationId, bookingId };
}

/** Accounts of the masters of the booking; masters without one add nobody. */
export function staffUserIds(
  items: readonly { staffUserId: string | null }[],
): string[] {
  return [...new Set(items.flatMap((item) => item.staffUserId ?? []))];
}

function kindNames(booking: StaffNoticeBooking, kind: StaffKind): string | null {
  return (
    unique(
      booking.items.filter((item) => item.staffKind === kind).map((item) => item.staffName),
    ).join(', ') || null
  );
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim()))];
}

/** «Анна К.» from a full name as one string («Анна Козлова»); null for an empty one. */
export function shortFullName(name: string | null): string | null {
  const [first, ...rest] = (name ?? '').trim().split(/\s+/);
  return shortClientName(first || null, rest.join(' ') || null);
}
