import { BookingStatus, ClientNoticeType, Prisma } from '@prisma/client';
import { ClientNoticeBooking } from '../interfaces/client-notice-booking.interface.js';
import {
  CLIENT_NOTICE_DELAY_MS,
  clientNoticeSendAt,
  clientNoticeToSend,
  clientRescheduleClientNotice,
  createdClientNotice,
  NO_CLIENT_NOTICE,
  restoredClientNotice,
  staffCancelClientNotice,
  staffRescheduleClientNotice,
} from './booking-client-notice.rules.js';

const now = new Date('2026-09-20T10:00:00.000Z');
const sendAt = new Date(now.getTime() + CLIENT_NOTICE_DELAY_MS);
const at = (iso: string) => new Date(iso);

const total = (amount: string) => new Prisma.Decimal(amount);

/** A booking whose services cost 50 (one at 30, one with a custom price of 20). */
function booking(overrides: Partial<ClientNoticeBooking> = {}) {
  const notice: ClientNoticeBooking = {
    status: BookingStatus.CONFIRMED,
    startAt: at('2026-09-21T10:00:00.000Z'),
    clientEmail: 'a@example.com',
    clientPhone: '+375291112233',
    notifyClient: true,
    ...NO_CLIENT_NOTICE,
    ...overrides,
  };
  return {
    ...notice,
    items: [
      { customPrice: null, chargedPrice: total('30.00') },
      { customPrice: total('20.00'), chargedPrice: total('25.00') },
    ],
  };
}

describe('createdClientNotice', () => {
  it('queues the confirmation after the undo window', () => {
    expect(createdClientNotice(booking(), true, now, sendAt)).toEqual({
      clientNoticeAt: sendAt,
      clientNoticeType: ClientNoticeType.CREATED,
      clientNoticeFromStartAt: null,
      clientNoticeFromTotal: null,
    });
  });

  it('queues it for a client with a phone only: the SMS may go', () => {
    expect(
      createdClientNotice(booking({ clientEmail: null }), true, now, sendAt)
        .clientNoticeType,
    ).toBe(ClientNoticeType.CREATED);
  });

  it('queues it for a client with an email only while emails are on', () => {
    const emailOnly = booking({ clientPhone: null });
    expect(
      createdClientNotice(emailOnly, true, now, sendAt).clientNoticeType,
    ).toBe(ClientNoticeType.CREATED);
    expect(createdClientNotice(emailOnly, false, now, sendAt)).toEqual(
      NO_CLIENT_NOTICE,
    );
  });

  it.each([
    ['staff opted out', { notifyClient: false }],
    ['there is no email nor phone', { clientEmail: null, clientPhone: null }],
    ['the visit is already over', { status: BookingStatus.COMPLETED }],
    ['the visit is in the past', { startAt: at('2026-09-20T09:00:00Z') }],
  ])('queues nothing when %s', (_case, overrides) => {
    expect(createdClientNotice(booking(overrides), true, now, sendAt)).toEqual(
      NO_CLIENT_NOTICE,
    );
  });
});

describe('staffRescheduleClientNotice', () => {
  const moved = (
    startAt: string,
    clientEmail: string | null = 'a@x.com',
    clientPhone: string | null = null,
  ) => ({
    startAt: at(startAt),
    clientEmail,
    clientPhone,
  });

  it('queues a move email from the old start and its price', () => {
    expect(
      staffRescheduleClientNotice(
        booking(),
        moved('2026-09-22T10:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toEqual({
      clientNoticeAt: sendAt,
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: at('2026-09-21T10:00:00.000Z'),
      clientNoticeFromTotal: total('50.00'),
    });
  });

  it('keeps the first start and price and pushes the send time on another move', () => {
    const pending = booking({
      startAt: at('2026-09-22T10:00:00Z'),
      clientNoticeAt: at('2026-09-20T09:59:00Z'),
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: at('2026-09-21T10:00:00Z'),
      clientNoticeFromTotal: total('45.00'),
    });
    expect(
      staffRescheduleClientNotice(
        pending,
        moved('2026-09-23T10:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toEqual({
      clientNoticeAt: sendAt,
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: at('2026-09-21T10:00:00Z'),
      clientNoticeFromTotal: total('45.00'),
    });
  });

  it('drops the email when the booking is moved back to where it was', () => {
    const pending = booking({
      startAt: at('2026-09-22T10:00:00Z'),
      clientNoticeAt: at('2026-09-20T09:59:00Z'),
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: at('2026-09-21T10:00:00Z'),
    });
    expect(
      staffRescheduleClientNotice(
        pending,
        moved('2026-09-21T10:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toEqual(NO_CLIENT_NOTICE);
  });

  it('keeps a pending creation email, delayed, so it carries the final time', () => {
    const created = booking({
      clientNoticeAt: at('2026-09-20T10:01:00Z'),
      clientNoticeType: ClientNoticeType.CREATED,
    });
    expect(
      staffRescheduleClientNotice(
        created,
        moved('2026-09-22T10:00:00Z'),
        false,
        now,
        sendAt,
      ),
    ).toEqual({
      clientNoticeAt: sendAt,
      clientNoticeType: ClientNoticeType.CREATED,
      clientNoticeFromStartAt: null,
      clientNoticeFromTotal: null,
    });
  });

  it('leaves a pending move email alone when only staff or prices change', () => {
    const pending = booking({
      clientNoticeAt: at('2026-09-20T09:59:00Z'),
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: at('2026-09-19T10:00:00Z'),
      clientNoticeFromTotal: total('45.00'),
    });
    expect(
      staffRescheduleClientNotice(
        pending,
        moved('2026-09-21T10:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toEqual({
      clientNoticeAt: at('2026-09-20T09:59:00Z'),
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: at('2026-09-19T10:00:00Z'),
      clientNoticeFromTotal: total('45.00'),
    });
  });

  it.each([
    ['emails are off and there is no phone', booking(), true, false],
    [
      'staff opted out at creation',
      booking({ notifyClient: false }),
      true,
      true,
    ],
    [
      'the email was removed in the same edit, no phone',
      booking(),
      false,
      true,
    ],
    [
      'the booking is no longer active',
      booking({ status: BookingStatus.NO_SHOW }),
      true,
      true,
    ],
  ])('queues nothing when %s', (_case, old, keepEmail, setting) => {
    expect(
      staffRescheduleClientNotice(
        old,
        moved('2026-09-22T10:00:00Z', keepEmail ? 'a@x.com' : null),
        setting,
        now,
        sendAt,
      ),
    ).toEqual(NO_CLIENT_NOTICE);
  });

  it('queues nothing for a move into the past', () => {
    expect(
      staffRescheduleClientNotice(
        booking(),
        moved('2026-09-20T08:00:00Z'),
        true,
        now,
        sendAt,
      ),
    ).toEqual(NO_CLIENT_NOTICE);
  });
});

describe('clientRescheduleClientNotice', () => {
  it('drops a pending staff move email, the client is told at once', () => {
    expect(
      clientRescheduleClientNotice(
        booking({
          clientNoticeAt: sendAt,
          clientNoticeType: ClientNoticeType.RESCHEDULED,
          clientNoticeFromStartAt: at('2026-09-21T09:00:00Z'),
        }),
      ),
    ).toEqual(NO_CLIENT_NOTICE);
  });

  it('keeps a pending creation email', () => {
    const created = {
      clientNoticeAt: sendAt,
      clientNoticeType: ClientNoticeType.CREATED,
      clientNoticeFromStartAt: null,
      clientNoticeFromTotal: null,
    };
    expect(clientRescheduleClientNotice(created)).toEqual(created);
  });
});

describe('staffCancelClientNotice', () => {
  it('queues the cancellation after the undo window', () => {
    expect(staffCancelClientNotice(booking(), true, now, sendAt)).toEqual({
      clientNoticeAt: sendAt,
      clientNoticeType: ClientNoticeType.CANCELLED,
      clientNoticeFromStartAt: null,
      clientNoticeFromTotal: null,
    });
  });

  it('sends nothing for a booking created in the same series', () => {
    expect(
      staffCancelClientNotice(
        booking({
          clientNoticeAt: sendAt,
          clientNoticeType: ClientNoticeType.CREATED,
        }),
        true,
        now,
        sendAt,
      ),
    ).toEqual(NO_CLIENT_NOTICE);
  });

  it('turns a pending move into the cancellation and keeps where it moved from', () => {
    expect(
      staffCancelClientNotice(
        booking({
          clientNoticeAt: at('2026-09-20T09:59:00Z'),
          clientNoticeType: ClientNoticeType.RESCHEDULED,
          clientNoticeFromStartAt: at('2026-09-19T10:00:00Z'),
          clientNoticeFromTotal: total('45.00'),
        }),
        true,
        now,
        sendAt,
      ),
    ).toEqual({
      clientNoticeAt: sendAt,
      clientNoticeType: ClientNoticeType.CANCELLED,
      clientNoticeFromStartAt: at('2026-09-19T10:00:00Z'),
      clientNoticeFromTotal: total('45.00'),
    });
  });

  it('ignores the per-booking opt-out, as the cancellation email did', () => {
    expect(
      staffCancelClientNotice(
        booking({ notifyClient: false }),
        true,
        now,
        sendAt,
      ).clientNoticeType,
    ).toBe(ClientNoticeType.CANCELLED);
  });

  it.each([
    ['the visit is in the past', { startAt: at('2026-09-20T09:00:00Z') }],
    ['the visit is over', { status: BookingStatus.COMPLETED }],
    ['the client has no contact', { clientEmail: null, clientPhone: null }],
  ])('queues nothing when %s', (_case, overrides) => {
    expect(
      staffCancelClientNotice(booking(overrides), true, now, sendAt),
    ).toEqual(NO_CLIENT_NOTICE);
  });
});

describe('restoredClientNotice', () => {
  const start = at('2026-09-21T10:00:00Z');

  it('drops a pending cancellation', () => {
    expect(
      restoredClientNotice(
        {
          ...NO_CLIENT_NOTICE,
          clientNoticeAt: sendAt,
          clientNoticeType: ClientNoticeType.CANCELLED,
        },
        start,
      ),
    ).toEqual(NO_CLIENT_NOTICE);
  });

  it('brings back the move the cancellation replaced', () => {
    expect(
      restoredClientNotice(
        {
          clientNoticeAt: sendAt,
          clientNoticeType: ClientNoticeType.CANCELLED,
          clientNoticeFromStartAt: at('2026-09-19T10:00:00Z'),
          clientNoticeFromTotal: total('45.00'),
        },
        start,
      ),
    ).toEqual({
      clientNoticeAt: sendAt,
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: at('2026-09-19T10:00:00Z'),
      clientNoticeFromTotal: total('45.00'),
    });
  });
});

describe('clientNoticeSendAt', () => {
  it('waits out the undo window by day', () => {
    // 13:00 in Minsk.
    expect(clientNoticeSendAt(now, 'Europe/Minsk')).toEqual(sendAt);
  });

  it('moves a notice of the night to 9:00 of the location', () => {
    // 22:30 in Minsk: goes out at 9:00 the next morning.
    expect(
      clientNoticeSendAt(at('2026-09-20T19:30:00Z'), 'Europe/Minsk'),
    ).toEqual(at('2026-09-21T06:00:00Z'));
  });
});

describe('clientNoticeToSend', () => {
  const created = booking({
    clientNoticeAt: now,
    clientNoticeType: ClientNoticeType.CREATED,
  });
  const moved = booking({
    clientNoticeAt: now,
    clientNoticeType: ClientNoticeType.RESCHEDULED,
    clientNoticeFromStartAt: at('2026-09-21T08:00:00Z'),
  });
  const cancelled = booking({
    status: BookingStatus.CANCELLED,
    clientNoticeAt: now,
    clientNoticeType: ClientNoticeType.CANCELLED,
  });

  it('tells what the series came to', () => {
    expect(clientNoticeToSend(created, now)).toBe(ClientNoticeType.CREATED);
    expect(clientNoticeToSend(moved, now)).toBe(ClientNoticeType.RESCHEDULED);
    expect(clientNoticeToSend(cancelled, now)).toBe(ClientNoticeType.CANCELLED);
  });

  it('decides without the contacts: channels are checked by the sender', () => {
    expect(clientNoticeToSend({ ...created, clientEmail: null }, now)).toBe(
      ClientNoticeType.CREATED,
    );
  });

  it.each([
    ['cancelled', { status: BookingStatus.CANCELLED }],
    ['started', { startAt: at('2026-09-20T09:00:00Z') }],
    ['opted out', { notifyClient: false }],
  ])('skips a creation of a booking that is %s', (_case, overrides) => {
    expect(clientNoticeToSend({ ...created, ...overrides }, now)).toBeNull();
  });

  it('skips a move whose booking ended up at the original time', () => {
    expect(
      clientNoticeToSend(
        { ...moved, clientNoticeFromStartAt: moved.startAt },
        now,
      ),
    ).toBeNull();
  });

  it('skips a cancellation of a visit restored or already started', () => {
    expect(
      clientNoticeToSend(
        { ...cancelled, status: BookingStatus.CONFIRMED },
        now,
      ),
    ).toBeNull();
    expect(
      clientNoticeToSend(
        { ...cancelled, startAt: at('2026-09-20T09:00:00Z') },
        now,
      ),
    ).toBeNull();
  });
});
