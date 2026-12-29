import { StaffNotification, StaffNotificationKind } from '@prisma/client';
import { addHours } from 'date-fns';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardDraft } from '../../telegram/interfaces/telegram-card-draft.interface.js';
import { StaffNoticeCardPayload } from '../interfaces/staff-notice-card-payload.interface.js';
import { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import { StaffNotificationLink } from '../interfaces/staff-notification-link.type.js';

/** Cards come without a sound from this hour of the location… */
const QUIET_FROM_HOUR = 21;
/** …until this one. */
const QUIET_UNTIL_HOUR = 9;
/** A notification that could not be sent for this long is old news. */
const CARD_LIFETIME_HOURS = 24;

/** Notifications about the visit itself: their cards follow the booking. Others stay as they were sent. */
export const BOOKING_CARD_KINDS: StaffNotificationKind[] = [
  StaffNotificationKind.BOOKING_CREATED,
  StaffNotificationKind.BOOKING_REQUESTED,
  StaffNotificationKind.BOOKING_CHANGED,
  StaffNotificationKind.BOOKING_CANCELLED,
  StaffNotificationKind.WAITLIST_ENROLLED,
  StaffNotificationKind.CLIENT_LATE,
];

export function followsBooking(kind: StaffNotificationKind): boolean {
  return BOOKING_CARD_KINDS.includes(kind);
}

export function isQuietHour(now: Date, timezone: string): boolean {
  const { hour } = TimeUtils.toZonedParts(now, timezone);
  return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
}

/** The Telegram card of a notification delivered at `now`; `inBell` - its row stays in the bell. */
export function noticeCardDraft(input: {
  row: StaffNotification;
  data: StaffNotificationData;
  linkId: string;
  timezone: string;
  inBell: boolean;
  now: Date;
}): TelegramCardDraft {
  const { row, data, linkId, timezone, inBell, now } = input;
  const common = {
    linkId,
    dedupeKey: `${linkId}:${row.id}`,
    brandId: row.brandId,
    locationId: row.locationId,
    silent: isQuietHour(now, timezone),
    sendAt: now,
    expiresAt: addHours(now, CARD_LIFETIME_HOURS),
  };
  // Drawn by `client-bot-conversations` from the state of the conversation.
  if (data.kind === StaffNotificationKind.CLIENT_WAITING)
    return {
      ...common,
      kind: TelegramCardKind.CLIENT_QUESTION,
      bookingId: null,
      sourceId: data.conversationId,
      payload: {},
    };
  const payload: StaffNoticeCardPayload = {
    notificationId: inBell ? row.id : null,
    onRequest: false,
    coalesce: row.coalesce,
    byClient: row.byClient,
    data,
    link: row.link as unknown as StaffNotificationLink,
    reviewId: row.reviewId,
  };
  return {
    ...common,
    kind: TelegramCardKind.NOTICE,
    bookingId: followsBooking(data.kind) ? row.bookingId : null,
    sourceId: row.id,
    payload: payload as unknown as TelegramCardDraft['payload'],
  };
}
