import { BookingClientNoticeType } from '@prisma/client';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';

/** Whether the location sends the email of a notice to a client who has an address. */
export function noticeEmailIsOn(
  type: BookingClientNoticeType,
  settings: ClientNotificationsRow,
  channel: ClientNoticeChannel | null,
): boolean {
  switch (type) {
    case BookingClientNoticeType.CREATED:
      return settings.emailStaffCreated;
    case BookingClientNoticeType.RESCHEDULED:
    case BookingClientNoticeType.STAFF_CHANGED:
      return settings.emailStaffRescheduled;
    case BookingClientNoticeType.CANCELLED:
      return settings.emailStaffCancelled;
    // The message is read sooner than the email; without both the status is by the link.
    case BookingClientNoticeType.WAITLIST_ENROLLED:
      return channel === null;
  }
}
