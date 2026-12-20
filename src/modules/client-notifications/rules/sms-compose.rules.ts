import { SMS_RENDERED_MAX_LENGTH } from '../constants/sms-text.constants.js';
import { BookingSmsDraft } from '../interfaces/booking-sms-draft.interface.js';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import {
  renderSmsText,
  smsDateTime,
  smsReason,
  smsServiceName,
  smsStaff,
  tidySmsText,
} from './sms-text.rules.js';

/** Full client name for the log. */
export function smsClientName(first: string, last: string): string | null {
  return (
    [first, last]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(' ') || null
  );
}

/** The SMS about a booking, rendered with its current start and staff. */
export function composeBookingSms(draft: BookingSmsDraft): NewSmsMessage {
  const { booking, profile } = draft;
  const { date, time } = smsDateTime(booking.startAt, profile.timezone);
  const rendered = renderSmsText(draft.template, {
    salon: profile.salon,
    date,
    time,
    clientName: booking.clientFirstName.trim(),
    staff: smsStaff(booking.staffNames),
    address: profile.address,
    locationPhone: profile.locationPhone,
    link: draft.link,
    service: smsServiceName(booking.serviceTitle),
    reason: smsReason(booking.cancellationReason),
  });
  const text = tidySmsText(rendered).slice(0, SMS_RENDERED_MAX_LENGTH);
  return {
    locationId: booking.locationId,
    bookingId: booking.id,
    phone: booking.clientPhone ?? '',
    clientName: smsClientName(booking.clientFirstName, booking.clientLastName),
    kind: draft.kind,
    reminderKey: draft.reminderKey,
    text,
    provider: draft.provider,
    sender: draft.sender,
    sendAt: draft.sendAt,
  };
}
