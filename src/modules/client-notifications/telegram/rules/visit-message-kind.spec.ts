import { BookingStatus, SmsMessageKind } from '@prisma/client';
import {
  isStillTrue,
  smsStatuses,
} from '../../rules/booking-message-fit.rules.js';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { currentMessageKind, visitMessageKind } from './visit-message-kind.js';

const { PENDING, CONFIRMED, CANCELLED } = BookingStatus;

describe('visitMessageKind', () => {
  it.each([
    [SmsMessageKind.SELF_BOOKED, CONFIRMED, BookingMessageKind.BOOKED],
    [SmsMessageKind.SELF_BOOKED, PENDING, BookingMessageKind.REQUESTED],
    [SmsMessageKind.SELF_RESCHEDULED, CONFIRMED, BookingMessageKind.MOVED],
    [
      SmsMessageKind.SELF_RESCHEDULED,
      PENDING,
      BookingMessageKind.MOVE_REQUESTED,
    ],
  ] as const)('%s of a %s booking is %s', (event, status, kind) => {
    expect(visitMessageKind(event, status, null)).toBe(kind);
  });

  it('a cancelled request was not accepted, a cancelled visit was cancelled', () => {
    const kind = (known: BookingStatus | null) =>
      visitMessageKind(SmsMessageKind.STAFF_CANCELLED, CANCELLED, known);
    expect(kind(PENDING)).toBe(BookingMessageKind.REQUEST_DECLINED);
    expect(kind(CONFIRMED)).toBe(BookingMessageKind.STAFF_CANCELLED);
    expect(kind(null)).toBe(BookingMessageKind.STAFF_CANCELLED);
  });
});

it('currentMessageKind: a request confirmed meanwhile is a booking', () => {
  expect(currentMessageKind(BookingMessageKind.REQUESTED, CONFIRMED)).toBe(
    BookingMessageKind.BOOKED,
  );
  expect(currentMessageKind(BookingMessageKind.MOVE_REQUESTED, CONFIRMED)).toBe(
    BookingMessageKind.MOVED,
  );
  expect(currentMessageKind(BookingMessageKind.REQUESTED, PENDING)).toBe(
    BookingMessageKind.REQUESTED,
  );
});

describe('isStillTrue', () => {
  const now = new Date('2026-12-25T09:00:00Z');
  const ahead = new Date('2026-12-25T10:00:00Z');

  it('needs the visit ahead and the status told', () => {
    expect(
      isStillTrue({ status: CONFIRMED, startAt: ahead }, [CONFIRMED], now),
    ).toBe(true);
    expect(
      isStillTrue({ status: CANCELLED, startAt: ahead }, [CONFIRMED], now),
    ).toBe(false);
    expect(
      isStillTrue({ status: CONFIRMED, startAt: now }, [CONFIRMED], now),
    ).toBe(false);
  });

  it('SMS: a cancellation of a cancelled one, a reminder of a request too', () => {
    expect(smsStatuses(SmsMessageKind.STAFF_CANCELLED)).toEqual([CANCELLED]);
    expect(smsStatuses(SmsMessageKind.SESSION_CANCELLED)).toEqual([CANCELLED]);
    expect(smsStatuses(SmsMessageKind.REMINDER)).toEqual([PENDING, CONFIRMED]);
    expect(smsStatuses(SmsMessageKind.STAFF_CREATED)).toEqual([CONFIRMED]);
  });
});
