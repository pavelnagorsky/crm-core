import {
  BookingStatus,
  CancelledBy,
  StaffNotificationKind,
} from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { dateTimeText, timeText } from '../../../shared/time/date-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { StaffBookingCardState } from '../enums/staff-booking-card-state.enum.js';
import { StaffBookingCardView } from '../interfaces/staff-booking-card-view.interface.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { StaffNotificationBookingData } from '../interfaces/staff-notification-booking-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import {
  bookingConfirmedText,
  bookingExpiredText,
  bookingNoShowText,
} from '../texts/booking.texts.js';
import { staffNotificationText } from '../texts/staff-notification.text.js';
import { bookingData } from './staff-notification-data.rules.js';

const { WAITING, EXPIRED, CANCELLED, ACTIVE } = StaffBookingCardState;

export function bookingCardState(
  booking: Pick<StaffNoticeCardBooking, 'status' | 'deleted' | 'startAt'>,
  now: Date,
): StaffBookingCardState {
  if (booking.deleted || booking.status === BookingStatus.CANCELLED)
    return CANCELLED;
  if (booking.status !== BookingStatus.PENDING) return ACTIVE;
  return booking.startAt > now ? WAITING : EXPIRED;
}

/**
 * The words of a card for the booking as it is now. `sent` - what the notification was about: a request that got its
 * answer says so, a visit moved since shows both times, anything else keeps its words with the current facts.
 */
export function bookingCardView(
  sent: StaffNotificationBookingData,
  booking: StaffNoticeCardBooking,
  context: StaffNotificationTextContext,
): StaffBookingCardView {
  const state = bookingCardState(booking, context.now);
  const asked =
    sent.kind === StaffNotificationKind.BOOKING_REQUESTED ||
    sent.awaitsConfirmation === true;
  const now = (
    kind: StaffNotificationBookingData['kind'],
    previousStartAt: string | null = null,
  ) => bookingData(kind, booking, previousStartAt);
  const moved = booking.startAt.toISOString() !== sent.startAt;
  switch (state) {
    case CANCELLED:
      return {
        state,
        answered: asked && !booking.deleted,
        text: staffNotificationText(
          now(StaffNotificationKind.BOOKING_CANCELLED),
          {
            ...context,
            byClient:
              !booking.deleted && booking.cancelledBy === CancelledBy.CLIENT,
          },
        ),
      };
    case EXPIRED:
      return {
        state,
        answered: false,
        text: bookingExpiredText(
          now(StaffNotificationKind.BOOKING_REQUESTED),
          context,
        ),
      };
    case WAITING:
      return {
        state,
        answered: false,
        text: staffNotificationText(
          sent.awaitsConfirmation && !moved
            ? {
                ...now(
                  StaffNotificationKind.BOOKING_CHANGED,
                  sent.previousStartAt,
                ),
                awaitsConfirmation: true,
              }
            : now(StaffNotificationKind.BOOKING_REQUESTED),
          context,
        ),
      };
    case ACTIVE:
      if (booking.status === BookingStatus.NO_SHOW)
        return {
          state,
          answered: asked,
          text: bookingNoShowText(
            now(StaffNotificationKind.BOOKING_CREATED),
            context,
          ),
        };
      if (asked || sent.kind === StaffNotificationKind.BOOKING_CANCELLED)
        return {
          state,
          answered: asked,
          text: bookingConfirmedText(
            now(StaffNotificationKind.BOOKING_CREATED),
            context,
          ),
        };
      return {
        state,
        answered: false,
        text: moved
          ? staffNotificationText(
              now(StaffNotificationKind.BOOKING_CHANGED, sent.startAt),
              { ...context, byClient: false },
            )
          : staffNotificationText(
              now(sent.kind, sent.previousStartAt),
              context,
            ),
      };
  }
}

/**
 * «кто ответил: Мария, 12:41»: who took the request, the first step after the last wait. What came later (the end of
 * the visit, a no-show) is not the answer. Null when nobody of the team decided it, and when the answer was turned
 * over since: a name next to «Отменена» must be of the one who cancelled.
 */
export function answeredBy(
  { steps, status }: Pick<StaffNoticeCardBooking, 'steps' | 'status'>,
  timezone: string,
  now: Date,
): string | null {
  const wait = steps.findLastIndex(
    (step) => step.status === BookingStatus.PENDING,
  );
  const answer = wait < 0 ? undefined : steps[wait + 1];
  if (!answer || answer.automatic) return null;
  if (answer.actorRole === AuditActorRole.CLIENT) return null;
  const { CANCELLED: cancelled } = BookingStatus;
  if ((answer.status === cancelled) !== (status === cancelled)) return null;
  const [name] = (answer.actorName ?? '')
    .trim()
    .split(regularExpressions.whitespace);
  if (!name) return null;
  const today =
    TimeUtils.zonedDateStr(answer.at, timezone) ===
    TimeUtils.zonedDateStr(now, timezone);
  const at = today
    ? timeText(answer.at, timezone)
    : dateTimeText(answer.at, timezone, now);
  return `кто ответил: ${name}, ${at}`;
}

/** One person or place does the whole visit: only then it can be moved from the bot. */
export function onlyPerformer<T extends { staffId: string }>(
  items: readonly T[],
): T | null {
  const [first] = items;
  return first && items.every((item) => item.staffId === first.staffId)
    ? first
    : null;
}
