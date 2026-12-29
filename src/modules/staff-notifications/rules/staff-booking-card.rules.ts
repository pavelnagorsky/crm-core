import {
  BookingStatus,
  CancelledBy,
  StaffNotificationKind,
} from '@prisma/client';
import { addMinutes } from 'date-fns';
import { ClientLateness } from '../../booking-lateness/interfaces/client-lateness.interface.js';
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

/** The visit is still to be, the client late or not: nobody has closed it. */
export function isExpected({
  status,
  deleted,
}: Pick<StaffNoticeCardBooking, 'status' | 'deleted'>): boolean {
  return (
    !deleted &&
    (status === BookingStatus.PENDING || status === BookingStatus.CONFIRMED)
  );
}

/** After the client was to come and an hour more there is nothing to answer. */
const LATE_ANSWER_MINUTES = 60;

/** «Ждём» is still to be said to these minutes: the client may have said others since. */
export function asksToWait(
  { late, ...booking }: StaffNoticeCardBooking,
  minutes: number | undefined,
  now: Date,
): boolean {
  return (
    late !== null &&
    !late.answer &&
    late.minutes === minutes &&
    isExpected(booking) &&
    now < addMinutes(booking.startAt, minutes + LATE_ANSWER_MINUTES)
  );
}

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
  if (
    sent.kind === StaffNotificationKind.CLIENT_LATE &&
    booking.late &&
    (isExpected(booking) ||
      (!booking.deleted && booking.status === BookingStatus.COMPLETED))
  )
    return lateView(state, booking, booking.late, context);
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

function lateView(
  state: StaffBookingCardState,
  booking: StaffNoticeCardBooking,
  { minutes, answer }: ClientLateness,
  context: StaffNotificationTextContext,
): StaffBookingCardView {
  const text = staffNotificationText(
    {
      ...bookingData(StaffNotificationKind.CLIENT_LATE, booking),
      lateMinutes: minutes,
    },
    context,
  );
  return {
    state,
    answered: answer !== null,
    text: answer
      ? {
          ...text,
          tone: 'good',
          lines: [...text.lines, 'Клиенту ответили: ждём'],
        }
      : text,
  };
}

/** Who has told a late client «Ждём». */
export function waitedBy(
  { late }: Pick<StaffNoticeCardBooking, 'late'>,
  timezone: string,
  now: Date,
): string | null {
  return late?.answer
    ? answererText(late.answer.name, late.answer.at, timezone, now)
    : null;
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
  return answererText(answer.actorName, answer.at, timezone, now);
}

function answererText(
  actorName: string | null,
  answeredAt: Date,
  timezone: string,
  now: Date,
): string | null {
  const [name] = (actorName ?? '').trim().split(regularExpressions.whitespace);
  if (!name) return null;
  const today =
    TimeUtils.zonedDateStr(answeredAt, timezone) ===
    TimeUtils.zonedDateStr(now, timezone);
  const at = today
    ? timeText(answeredAt, timezone)
    : dateTimeText(answeredAt, timezone, now);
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
