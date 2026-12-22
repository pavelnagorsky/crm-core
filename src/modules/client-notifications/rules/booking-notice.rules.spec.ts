import { BookingClientNoticeType, BookingStatus, Prisma } from '@prisma/client';
import { BookingNoticeSubject } from '../interfaces/booking-notice-subject.interface.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import {
  CLIENT_NOTICE_DELAY_MS,
  confirmationIsTold,
  noticeFor,
  noticeSendAt,
} from './booking-notice.rules.js';

const now = new Date('2026-09-20T10:00:00.000Z');
const at = (iso: string) => new Date(iso);
const start = at('2026-09-21T10:00:00.000Z');
const { CREATED, RESCHEDULED, CANCELLED } = BookingClientNoticeType;

function booking(
  overrides: Partial<BookingNoticeSubject> = {},
): BookingNoticeSubject {
  return {
    status: BookingStatus.CONFIRMED,
    startAt: start,
    clientEmail: 'a@example.com',
    clientPhone: '+375291112233',
    notifyClient: true,
    groupSessionId: null,
    fromWaitlist: false,
    createdByUserId: null,
    items: [{ staffId: 's1' }],
    ...overrides,
  };
}

function known(overrides: Partial<KnownBooking> = {}): KnownBooking {
  return {
    status: BookingStatus.CONFIRMED,
    startAt: start,
    total: new Prisma.Decimal('45.00'),
    staffIds: ['s1'],
    ...overrides,
  };
}

describe('noticeFor: the client has not heard of the booking', () => {
  it('confirms an active booking', () => {
    expect(noticeFor(null, booking(), now)).toBe(CREATED);
    expect(
      noticeFor(null, booking({ status: BookingStatus.PENDING }), now),
    ).toBe(CREATED);
  });

  it('confirms for a client with a phone only, or an email only', () => {
    expect(noticeFor(null, booking({ clientEmail: null }), now)).toBe(CREATED);
    expect(noticeFor(null, booking({ clientPhone: null }), now)).toBe(CREATED);
  });

  it.each([
    ['the client is not to be told', { notifyClient: false }],
    ['there is no way to reach them', { clientEmail: null, clientPhone: null }],
    ['the booking is cancelled', { status: BookingStatus.CANCELLED }],
    ['the booking is completed', { status: BookingStatus.COMPLETED }],
  ])('says nothing when %s', (_name, overrides) => {
    expect(noticeFor(null, booking(overrides), now)).toBeNull();
  });
});

describe('noticeFor: the client knew an active booking', () => {
  it('says nothing when it is as they know it', () => {
    expect(noticeFor(known(), booking(), now)).toBeNull();
    expect(
      noticeFor(
        known({ status: BookingStatus.PENDING }),
        booking({ status: BookingStatus.CONFIRMED }),
        now,
      ),
    ).toBeNull();
  });

  it('tells a move from the time they know', () => {
    const moved = booking({ startAt: at('2026-09-21T12:00:00.000Z') });
    expect(noticeFor(known(), moved, now)).toBe(RESCHEDULED);
  });

  it('says nothing about a move that went back to the time they know', () => {
    expect(
      noticeFor(known({ startAt: start }), booking({ startAt: start }), now),
    ).toBeNull();
  });

  it('keeps a move to itself when the client is not to be told', () => {
    const moved = booking({
      startAt: at('2026-09-21T12:00:00.000Z'),
      notifyClient: false,
    });
    expect(noticeFor(known(), moved, now)).toBeNull();
  });

  it('tells a cancellation, whatever the client switch says', () => {
    const cancelled = booking({
      status: BookingStatus.CANCELLED,
      notifyClient: false,
    });
    expect(noticeFor(known(), cancelled, now)).toBe(CANCELLED);
  });

  it('tells a cancellation even after a move', () => {
    const cancelled = booking({
      status: BookingStatus.CANCELLED,
      startAt: at('2026-09-21T12:00:00.000Z'),
    });
    expect(noticeFor(known(), cancelled, now)).toBe(CANCELLED);
  });

  it.each([BookingStatus.COMPLETED, BookingStatus.NO_SHOW])(
    'says nothing when the booking became %s',
    (status) => {
      expect(noticeFor(known(), booking({ status }), now)).toBeNull();
    },
  );
});

describe('noticeFor: the client knew an inactive booking', () => {
  it('leaves the restored booking to BookingEventsSubscriber', () => {
    expect(
      noticeFor(known({ status: BookingStatus.CANCELLED }), booking(), now),
    ).toBeNull();
  });

  it('says nothing while it stays inactive', () => {
    expect(
      noticeFor(
        known({ status: BookingStatus.CANCELLED }),
        booking({ status: BookingStatus.CANCELLED }),
        now,
      ),
    ).toBeNull();
  });
});

describe('noticeFor: the visit has started', () => {
  it.each([
    ['new', null, booking()],
    ['moved', known(), booking({ startAt: at('2026-09-20T09:00:00.000Z') })],
    [
      'cancelled',
      known({ startAt: at('2026-09-20T09:00:00.000Z') }),
      booking({
        status: BookingStatus.CANCELLED,
        startAt: at('2026-09-20T09:00:00.000Z'),
      }),
    ],
  ])('says nothing about a %s booking', (_name, knownBooking, current) => {
    const late = at('2026-09-20T09:30:00.000Z');
    expect(
      noticeFor(
        knownBooking,
        { ...current, startAt: at('2026-09-20T09:00:00.000Z') },
        late,
      ),
    ).toBeNull();
  });
});

describe('noticeSendAt', () => {
  it('waits out the undo window by day', () => {
    // 13:00 in Minsk.
    expect(noticeSendAt(now, 'Europe/Minsk')).toEqual(
      new Date(now.getTime() + CLIENT_NOTICE_DELAY_MS),
    );
  });

  it('moves a notice of the night to 9:00 of the location', () => {
    // 22:30 in Minsk: goes out at 9:00 the next morning.
    expect(noticeSendAt(at('2026-09-20T19:30:00Z'), 'Europe/Minsk')).toEqual(
      at('2026-09-21T06:00:00Z'),
    );
  });
});

describe('noticeFor: another person leads the group session', () => {
  const session = (overrides: Partial<BookingNoticeSubject> = {}) =>
    booking({
      groupSessionId: 'gs1',
      items: [{ staffId: 's2' }],
      ...overrides,
    });

  it('is told once the trainer is not the one the client knows', () => {
    expect(noticeFor(known(), session(), now)).toBe(
      BookingClientNoticeType.STAFF_CHANGED,
    );
    expect(noticeFor(known({ staffIds: ['s2'] }), session(), now)).toBeNull();
  });

  it('a move says it all, a cancellation too', () => {
    const later = at('2026-09-22T10:00:00.000Z');
    expect(noticeFor(known(), session({ startAt: later }), now)).toBe(
      RESCHEDULED,
    );
    expect(
      noticeFor(known(), session({ status: BookingStatus.CANCELLED }), now),
    ).toBe(CANCELLED);
  });

  it('silent: not a session, the trainer the client knew is unknown, «Не уведомлять»', () => {
    expect(
      noticeFor(known(), session({ groupSessionId: null }), now),
    ).toBeNull();
    expect(noticeFor(known({ staffIds: null }), session(), now)).toBeNull();
    expect(
      noticeFor(known(), session({ notifyClient: false }), now),
    ).toBeNull();
  });
});

describe('noticeFor: booked from the waitlist', () => {
  it('says a seat freed up', () => {
    expect(noticeFor(null, booking({ fromWaitlist: true }), now)).toBe(
      BookingClientNoticeType.WAITLIST_ENROLLED,
    );
  });

  it('staff who book a guest of the line tell it as their own booking', () => {
    expect(
      noticeFor(
        null,
        booking({ fromWaitlist: true, createdByUserId: 'user-1' }),
        now,
      ),
    ).toBe(BookingClientNoticeType.CREATED);
  });

  it('a request of an unverified phone is an ordinary new booking', () => {
    expect(
      noticeFor(
        null,
        booking({ fromWaitlist: true, status: BookingStatus.PENDING }),
        now,
      ),
    ).toBe(CREATED);
  });

  it('silent with «Не уведомлять» or without contacts', () => {
    expect(
      noticeFor(
        null,
        booking({ fromWaitlist: true, notifyClient: false }),
        now,
      ),
    ).toBeNull();
    expect(
      noticeFor(
        null,
        booking({ fromWaitlist: true, clientEmail: null, clientPhone: null }),
        now,
      ),
    ).toBeNull();
  });
});

describe('confirmationIsTold', () => {
  const { PENDING, CONFIRMED, CANCELLED: OFF } = BookingStatus;

  it('tells a confirmed request of a visit ahead to a client with contacts', () => {
    expect(confirmationIsTold(PENDING, booking(), now)).toBe(true);
  });

  it.each([
    ['was not a request', CONFIRMED, booking()],
    ['is not confirmed', PENDING, booking({ status: OFF })],
    ['has started', PENDING, booking({ startAt: now })],
    ['has no contacts', PENDING, booking({ clientEmail: null, clientPhone: null })],
  ])('stays silent when the booking %s', (_case, before, after) => {
    expect(confirmationIsTold(before, after, now)).toBe(false);
  });
});
