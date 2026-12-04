import { SmsMessageKind, SmsProviderKind } from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNoticeProduct } from '../interfaces/staff-notice-product.interface.js';
import { StaffNotificationPayload } from '../interfaces/staff-notification-payload.interface.js';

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

export function bookingPayload(
  booking: StaffNoticeBooking | null,
  extra: {
    previousStartAt?: Date | null;
    rating?: number | null;
    smsKind?: SmsMessageKind | null;
    smsProvider?: SmsProviderKind | null;
    smsError?: SmsServiceError | null;
    clientName?: string | null;
    products?: StaffNoticeProduct[];
  } = {},
): StaffNotificationPayload {
  return {
    clientName:
      extra.clientName !== undefined
        ? extra.clientName
        : booking
          ? shortClientName(booking.clientFirstName, booking.clientLastName)
          : null,
    serviceTitle: booking
      ? unique(booking.items.map((item) => item.serviceTitle)).join(', ') ||
        null
      : null,
    staffName: booking
      ? unique(booking.items.map((item) => item.staffName)).join(', ') || null
      : null,
    startAt: booking?.startAt.toISOString() ?? null,
    endAt: booking?.endAt.toISOString() ?? null,
    previousStartAt: extra.previousStartAt?.toISOString() ?? null,
    rating: extra.rating ?? null,
    smsKind: extra.smsKind ?? null,
    smsProvider: extra.smsProvider ?? null,
    smsError: extra.smsError ?? null,
    ...(extra.products ? { products: extra.products } : {}),
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim()))];
}
