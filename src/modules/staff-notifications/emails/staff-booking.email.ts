import { StaffBookingEvent } from '../../notifications/enums/staff-booking-event.enum.js';
import { StaffBookingNotification } from '../../notifications/messages/staff-booking.notification.js';
import { staffPerformerRows } from '../rules/staff-notification-email.rules.js';
import { STAFF_SMS_KIND_LABELS } from '../constants/staff-sms-kind-labels.constants.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';

/** The booking email of this variant; nothing when the notification has no visit to show. */
export function staffBookingEmail(
  event: StaffBookingEvent,
): StaffNotificationEmail {
  return (context) => {
    const { data, link } = context;
    if (
      link.type !== StaffNotificationLinkType.BOOKING ||
      !('clientName' in data) ||
      !('startAt' in data) ||
      !data.startAt ||
      !data.endAt
    )
      return null;
    return new StaffBookingNotification({
      event,
      recipientEmail: context.recipientEmail,
      recipientFirstName: context.recipientFirstName,
      bookingId: link.bookingId,
      locationId: link.locationId,
      locationName: context.locationName,
      clientName: data.clientName,
      serviceTitle: data.serviceTitle ?? '',
      performers: staffPerformerRows(data, context.resourceLabel),
      startAt: new Date(data.startAt),
      endAt: new Date(data.endAt),
      timezone: context.timezone,
      previousStartAt:
        'previousStartAt' in data && data.previousStartAt
          ? new Date(data.previousStartAt)
          : null,
      rating: 'rating' in data ? data.rating : null,
      smsLabel: 'smsKind' in data ? STAFF_SMS_KIND_LABELS[data.smsKind] : null,
      lateMinutes: 'lateMinutes' in data ? (data.lateMinutes ?? null) : null,
      bookingUrl: new URL(
        `/app/locations/${link.locationId}/bookings/${link.bookingId}`,
        context.frontendDomain,
      ).toString(),
    });
  };
}
