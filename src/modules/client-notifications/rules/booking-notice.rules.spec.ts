import { BookingClientNoticeType, BookingStatus, Prisma } from '@prisma/client';
import { BookingNoticeState } from '../interfaces/booking-notice-state.interface.js';
import { BookingNoticeSubject } from '../interfaces/booking-notice-subject.interface.js';
import {
  CLIENT_NOTICE_DELAY_MS,
  clientMovedNotice,
  createdNotice,
  noticeSendAt,
  noticeToSend,
  restoredNotice,
  staffCancelledNotice,
  staffMovedNotice,
} from './booking-notice.rules.js';

const now = new Date('2026-09-20T10:00:00.000Z');
const sendAt = new Date(now.getTime() + CLIENT_NOTICE_DELAY_MS);
const at = (iso: string) => new Date(iso);
const total = (amount: string) => new Prisma.Decimal(amount);

function booking(
  overrides: Partial<BookingNoticeSubject> = {},
): BookingNoticeSubject {
  return {
    status: BookingStatus.CONFIRMED,
    startAt: at('2026-09-21T10:00:00.000Z'),
    clientEmail: 'a@example.com',
    clientPhone: '+375291112233',
    notifyClient: true,
    ...overrides,
  };
}

function notice(
  type: BookingClientNoticeType,
  overrides: Partial<BookingNoticeState> = {},
): BookingNoticeState {
  return { type, sendAt, fromStartAt: null, fromTotal: null, ...overrides };
}

describe('createdNotice', () => {
  it('queues the confirmation after the undo window', () => {
    expect(createdNotice(booking(), true, now, sendAt)).toEqual(
      notice(BookingClientNoticeType.CREATED),
    );
  });

  it('queues it for a client with a phone only: the SMS may go', () => {
    expect(
      createdNotice(booking({ clientEmail: null }), true, now, sendAt)?.type,
    ).toBe(BookingClientNoticeType.CREATED);
  });

  it('queues it for a client with an email only while emails are on', () => {
    const emailOnly = booking({ clientPhone: null });
    expect(createdNotice(emailOnly, true, now, sendAt)?.type).toBe(
      BookingClientNoticeType.CREATED,
    );
    expect(createdNotice(emailOnly, false, now, sendAt)).toBeNull();
  });

  it.each([
    ['staff opted out', { notifyClient: false }],
    ['there is no email nor phone', { clientEmail: null, clientPhone: null }],
    ['the visit is already over', { status: BookingStatus.COMPLETED }],
    ['the visit is in the past', { startAt: at('2026-09-20T09:00:00Z') }],
  ])('queues nothing when %s', (_case, overrides) => {
    expect(createdNotice(booking(overrides), true, now, sendAt)).toBeNull();
  });
});

describe('staffMovedNotice', () => {
  const before = {
    status: BookingStatus.CONFIRMED,
    startAt: at('2026-09-21T10:00:00.000Z'),
    servicesTotal: total('50.00'),
  };
  const moved = (
    startAt: string,
    overrides: Partial<BookingNoticeSubject> = {},
  ) => booking({ startAt: at(startAt), clientPhone: null, ...overrides });

  it('queues a move notice from the old start and its price', () => {
    expect(
      staffMovedNotice(
        null,
        before,
        moved('2026-09-22T10:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toEqual(
      notice(BookingClientNoticeType.RESCHEDULED, {
        fromStartAt: before.startAt,
        fromTotal: total('50.00'),
      }),
    );
  });

  it('keeps the first start and price and pushes the send time on another move', () => {
    const pending = notice(BookingClientNoticeType.RESCHEDULED, {
      sendAt: at('2026-09-20T09:59:00Z'),
      fromStartAt: at('2026-09-21T10:00:00Z'),
      fromTotal: total('45.00'),
    });
    expect(
      staffMovedNotice(
        pending,
        { ...before, startAt: at('2026-09-22T10:00:00Z') },
        moved('2026-09-23T10:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toEqual({ ...pending, sendAt });
  });

  it('drops the notice when the booking is moved back to where it was', () => {
    const pending = notice(BookingClientNoticeType.RESCHEDULED, {
      fromStartAt: at('2026-09-21T10:00:00Z'),
    });
    expect(
      staffMovedNotice(
        pending,
        { ...before, startAt: at('2026-09-22T10:00:00Z') },
        moved('2026-09-21T10:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toBeNull();
  });

  it('keeps a pending creation notice, delayed, so it carries the final time', () => {
    expect(
      staffMovedNotice(
        notice(BookingClientNoticeType.CREATED, {
          sendAt: at('2026-09-20T10:01:00Z'),
        }),
        before,
        moved('2026-09-22T10:00:00Z'),
        false,
        now,
        sendAt,
      ),
    ).toEqual(notice(BookingClientNoticeType.CREATED));
  });

  it('leaves a pending move notice alone when the start does not change', () => {
    const pending = notice(BookingClientNoticeType.RESCHEDULED, {
      sendAt: at('2026-09-20T09:59:00Z'),
      fromStartAt: at('2026-09-19T10:00:00Z'),
      fromTotal: total('45.00'),
    });
    expect(
      staffMovedNotice(
        pending,
        before,
        moved('2026-09-21T10:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toBe(pending);
  });

  it.each([
    ['emails are off and there is no phone', {}, true, false],
    ['staff opted out at creation', { notifyClient: false }, true, true],
    ['the email was removed, no phone', { clientEmail: null }, true, true],
    ['the booking is no longer active', {}, false, true],
  ])('queues nothing when %s', (_case, overrides, active, setting) => {
    expect(
      staffMovedNotice(
        null,
        active ? before : { ...before, status: BookingStatus.NO_SHOW },
        moved('2026-09-22T10:00:00Z', overrides),
        setting,
        now,
        sendAt,
      ),
    ).toBeNull();
  });

  it('queues nothing for a move into the past', () => {
    expect(
      staffMovedNotice(
        null,
        before,
        moved('2026-09-20T08:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toBeNull();
  });
});

describe('clientMovedNotice', () => {
  it('drops a pending staff move notice, the client is told at once', () => {
    expect(
      clientMovedNotice(
        notice(BookingClientNoticeType.RESCHEDULED, {
          fromStartAt: at('2026-09-21T09:00:00Z'),
        }),
      ),
    ).toBeNull();
  });

  it('keeps a pending creation notice', () => {
    const created = notice(BookingClientNoticeType.CREATED);
    expect(clientMovedNotice(created)).toBe(created);
  });
});

describe('staffCancelledNotice', () => {
  it('queues the cancellation after the undo window', () => {
    expect(staffCancelledNotice(null, booking(), true, now, sendAt)).toEqual(
      notice(BookingClientNoticeType.CANCELLED),
    );
  });

  it('sends nothing for a booking created in the same series', () => {
    expect(
      staffCancelledNotice(
        notice(BookingClientNoticeType.CREATED),
        booking(),
        true,
        now,
        sendAt,
      ),
    ).toBeNull();
  });

  it('turns a pending move into the cancellation and keeps where it moved from', () => {
    expect(
      staffCancelledNotice(
        notice(BookingClientNoticeType.RESCHEDULED, {
          sendAt: at('2026-09-20T09:59:00Z'),
          fromStartAt: at('2026-09-19T10:00:00Z'),
          fromTotal: total('45.00'),
        }),
        booking(),
        true,
        now,
        sendAt,
      ),
    ).toEqual(
      notice(BookingClientNoticeType.CANCELLED, {
        fromStartAt: at('2026-09-19T10:00:00Z'),
        fromTotal: total('45.00'),
      }),
    );
  });

  it('ignores the per-booking opt-out', () => {
    expect(
      staffCancelledNotice(
        null,
        booking({ notifyClient: false }),
        true,
        now,
        sendAt,
      )?.type,
    ).toBe(BookingClientNoticeType.CANCELLED);
  });

  it.each([
    ['the visit is in the past', { startAt: at('2026-09-20T09:00:00Z') }],
    ['the visit is over', { status: BookingStatus.COMPLETED }],
    ['the client has no contact', { clientEmail: null, clientPhone: null }],
  ])('queues nothing when %s', (_case, overrides) => {
    expect(
      staffCancelledNotice(null, booking(overrides), true, now, sendAt),
    ).toBeNull();
  });
});

describe('restoredNotice', () => {
  const start = at('2026-09-21T10:00:00Z');

  it('drops a pending cancellation', () => {
    expect(
      restoredNotice(notice(BookingClientNoticeType.CANCELLED), start),
    ).toBeNull();
  });

  it('brings back the move the cancellation replaced', () => {
    const cancelled = notice(BookingClientNoticeType.CANCELLED, {
      fromStartAt: at('2026-09-19T10:00:00Z'),
      fromTotal: total('45.00'),
    });
    expect(restoredNotice(cancelled, start)).toEqual({
      ...cancelled,
      type: BookingClientNoticeType.RESCHEDULED,
    });
  });

  it('keeps another notice and nothing stays nothing', () => {
    const created = notice(BookingClientNoticeType.CREATED);
    expect(restoredNotice(created, start)).toBe(created);
    expect(restoredNotice(null, start)).toBeNull();
  });
});

describe('noticeSendAt', () => {
  it('waits out the undo window by day', () => {
    // 13:00 in Minsk.
    expect(noticeSendAt(now, 'Europe/Minsk')).toEqual(sendAt);
  });

  it('moves a notice of the night to 9:00 of the location', () => {
    // 22:30 in Minsk: goes out at 9:00 the next morning.
    expect(noticeSendAt(at('2026-09-20T19:30:00Z'), 'Europe/Minsk')).toEqual(
      at('2026-09-21T06:00:00Z'),
    );
  });
});

describe('noticeToSend', () => {
  const created = notice(BookingClientNoticeType.CREATED);
  const moved = notice(BookingClientNoticeType.RESCHEDULED, {
    fromStartAt: at('2026-09-21T08:00:00Z'),
  });
  const cancelled = notice(BookingClientNoticeType.CANCELLED);

  it('tells what the series came to', () => {
    expect(noticeToSend(created, booking(), now)).toBe(
      BookingClientNoticeType.CREATED,
    );
    expect(noticeToSend(moved, booking(), now)).toBe(
      BookingClientNoticeType.RESCHEDULED,
    );
    expect(
      noticeToSend(
        cancelled,
        booking({ status: BookingStatus.CANCELLED }),
        now,
      ),
    ).toBe(BookingClientNoticeType.CANCELLED);
  });

  it.each([
    ['cancelled', { status: BookingStatus.CANCELLED }],
    ['started', { startAt: at('2026-09-20T09:00:00Z') }],
    ['opted out', { notifyClient: false }],
  ])('skips a creation of a booking that is %s', (_case, overrides) => {
    expect(noticeToSend(created, booking(overrides), now)).toBeNull();
  });

  it('skips a move whose booking ended up at the original time', () => {
    expect(
      noticeToSend(
        moved,
        booking({ startAt: at('2026-09-21T08:00:00Z') }),
        now,
      ),
    ).toBeNull();
  });

  it('skips a cancellation of a visit restored or already started', () => {
    expect(noticeToSend(cancelled, booking(), now)).toBeNull();
    expect(
      noticeToSend(
        cancelled,
        booking({
          status: BookingStatus.CANCELLED,
          startAt: at('2026-09-20T09:00:00Z'),
        }),
        now,
      ),
    ).toBeNull();
  });
});
