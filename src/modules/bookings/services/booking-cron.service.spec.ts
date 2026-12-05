import { BookingStatus, ClientNoticeType, Prisma } from '@prisma/client';
import { booking } from '../testing/factories/booking.factory.js';
import {
  CRON_BATCH_SIZE,
  REVIEW_REQUEST_DELAY_MS,
  REVIEW_REQUEST_MAX_AGE_MS,
} from '../rules/booking-cron.rules.js';
import { BookingCronService } from './booking-cron.service.js';

function setup() {
  const db = { booking: { findMany: vi.fn(), updateMany: vi.fn() } };
  const database = {
    ...db,
    $transaction: vi.fn(async (callback: (tx: typeof db) => unknown) =>
      callback(db),
    ),
  };
  const locations = { acquireActiveOperationLock: vi.fn() };
  const reviews = { findReviewedBookingIds: vi.fn() };
  const events = { reviewRequestDue: vi.fn(), clientNoticeDue: vi.fn() };
  const service = new BookingCronService(
    database as never,
    {} as never,
    locations as never,
    reviews as never,
    events as never,
  );
  locations.acquireActiveOperationLock.mockResolvedValue(true);
  reviews.findReviewedBookingIds.mockResolvedValue(new Set());
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  return { service, db, database, locations, reviews, events };
}

describe('BookingCronService.sendReviewRequests', () => {
  const completed = booking({
    id: 'b1',
    locationId: 'biz',
    clientEmail: 'a@example.com',
    status: BookingStatus.COMPLETED,
    updatedAt: new Date('2026-09-24T11:05:00.000Z'),
  });
  const reviewableLocation = {
    deletedAt: null,
    brand: { deletedAt: null },
    reviewsEnabled: true,
  };

  it('selects completed visits of review-enabled locations in the request window', async () => {
    const { service, db } = setup();
    db.booking.findMany.mockResolvedValue([completed]);
    await service.sendReviewRequests();
    const where = db.booking.findMany.mock.calls[0][0].where;
    const from = where.endAt.gt as Date;
    const to = where.endAt.lte as Date;
    expect(to.getTime() - from.getTime()).toBe(
      REVIEW_REQUEST_MAX_AGE_MS - REVIEW_REQUEST_DELAY_MS,
    );
    expect(where).toMatchObject({
      status: BookingStatus.COMPLETED,
      OR: [{ clientEmail: { not: null } }, { clientPhone: { not: null } }],
      reviewRequestSentAt: null,
      deletedAt: null,
      location: reviewableLocation,
    });
  });

  it('claims the booking and publishes the request in the same transaction', async () => {
    const { service, db, events } = setup();
    db.booking.findMany.mockResolvedValue([completed]);
    await service.sendReviewRequests();
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'b1',
        deletedAt: null,
        reviewRequestSentAt: null,
        updatedAt: completed.updatedAt,
        status: BookingStatus.COMPLETED,
        location: reviewableLocation,
      },
      data: { reviewRequestSentAt: expect.any(Date) },
    });
    expect(events.reviewRequestDue).toHaveBeenCalledExactlyOnceWith(
      db,
      completed,
    );
  });

  it('a failed publish rolls the claim back, so the next run retries', async () => {
    const { service, db, database, events } = setup();
    db.booking.findMany.mockResolvedValue([completed]);
    events.reviewRequestDue.mockRejectedValueOnce(new Error('db down'));
    await expect(service.sendReviewRequests()).resolves.toBeUndefined();
    expect(database.$transaction).toHaveBeenCalledTimes(1);
  });

  it('does not ask clients who already reviewed the visit', async () => {
    const { service, db, reviews, events } = setup();
    db.booking.findMany.mockResolvedValue([completed]);
    reviews.findReviewedBookingIds.mockResolvedValue(new Set(['b1']));
    await service.sendReviewRequests();
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(events.reviewRequestDue).not.toHaveBeenCalled();
  });

  it('does nothing when there are no candidates', async () => {
    const { service, db, reviews, events } = setup();
    db.booking.findMany.mockResolvedValue([]);
    await service.sendReviewRequests();
    expect(reviews.findReviewedBookingIds).not.toHaveBeenCalled();
    expect(events.reviewRequestDue).not.toHaveBeenCalled();
  });

  it('publishes nothing when another run claimed the booking first', async () => {
    const { service, db, events } = setup();
    db.booking.findMany.mockResolvedValue([completed]);
    db.booking.updateMany.mockResolvedValue({ count: 0 });
    await service.sendReviewRequests();
    expect(events.reviewRequestDue).not.toHaveBeenCalled();
  });

  it('rechecks the location state before claiming', async () => {
    const { service, db, locations, events } = setup();
    db.booking.findMany.mockResolvedValue([completed]);
    locations.acquireActiveOperationLock.mockResolvedValue(false);
    await service.sendReviewRequests();
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(events.reviewRequestDue).not.toHaveBeenCalled();
  });
});

describe('BookingCronService.sendClientNotices', () => {
  const now = new Date('2026-09-20T10:00:00.000Z');
  const pending = (overrides: Parameters<typeof booking>[0] = {}) =>
    booking({
      locationId: 'biz',
      clientEmail: 'a@example.com',
      startAt: new Date('2026-09-21T10:00:00.000Z'),
      updatedAt: new Date('2026-09-20T09:57:00.000Z'),
      clientNoticeAt: new Date('2026-09-20T09:59:00.000Z'),
      clientNoticeType: ClientNoticeType.CREATED,
      ...overrides,
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });
  afterEach(() => vi.useRealTimers());

  it('clears a due notice without bumping the version and publishes it in the same transaction', async () => {
    const { service, db, events } = setup();
    const due = pending();
    db.booking.findMany.mockResolvedValue([due]);

    await service.sendClientNotices();

    expect(db.booking.findMany.mock.calls[0][0].where.clientNoticeAt).toEqual({
      lte: now,
    });
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: due.id,
        clientNoticeAt: due.clientNoticeAt,
        updatedAt: due.updatedAt,
      }),
      data: {
        clientNoticeAt: null,
        clientNoticeType: null,
        clientNoticeFromStartAt: null,
        clientNoticeFromTotal: null,
        updatedAt: due.updatedAt,
      },
    });
    expect(events.clientNoticeDue).toHaveBeenCalledExactlyOnceWith(
      db,
      due,
      ClientNoticeType.CREATED,
    );
  });

  it('publishes a due move with the start and the price before the series', async () => {
    const { service, db, events } = setup();
    const due = pending({
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: new Date('2026-09-21T08:00:00.000Z'),
      clientNoticeFromTotal: new Prisma.Decimal('51.00'),
    });
    db.booking.findMany.mockResolvedValue([due]);

    await service.sendClientNotices();

    expect(events.clientNoticeDue).toHaveBeenCalledExactlyOnceWith(
      db,
      due,
      ClientNoticeType.RESCHEDULED,
    );
  });

  it('leaves the notice in place when the event cannot be written', async () => {
    const { service, db, database, events } = setup();
    db.booking.findMany.mockResolvedValue([pending()]);
    events.clientNoticeDue.mockRejectedValueOnce(new Error('db down'));

    await expect(service.sendClientNotices()).resolves.toBeUndefined();
    // The real transaction rolls back the cleared notice; the next run retries it.
    expect(database.$transaction).toHaveBeenCalledOnce();
  });

  it('publishes nothing when another worker already claimed it', async () => {
    const { service, db, events } = setup();
    db.booking.findMany.mockResolvedValue([pending()]);
    db.booking.updateMany.mockResolvedValue({ count: 0 });

    await service.sendClientNotices();

    expect(events.clientNoticeDue).not.toHaveBeenCalled();
  });

  it.each([
    ['the booking was cancelled', { status: BookingStatus.CANCELLED }],
    ['the visit has started', { startAt: new Date('2026-09-20T09:30:00Z') }],
  ])('clears but does not publish when %s', async (_case, overrides) => {
    const { service, db, events } = setup();
    db.booking.findMany.mockResolvedValue([pending(overrides)]);

    await service.sendClientNotices();

    expect(db.booking.updateMany).toHaveBeenCalledOnce();
    expect(events.clientNoticeDue).not.toHaveBeenCalled();
  });
});

describe('BookingCronService.purgeClickIds', () => {
  it('erases click ids older than 90 days and keeps their type', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const service = new BookingCronService(
      { bookingTrafficTouch: { updateMany } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.purgeClickIds(new Date('2026-11-20T04:00:00.000Z')),
    ).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        clickId: { not: null },
        createdAt: { lt: new Date('2026-08-22T04:00:00.000Z') },
      },
      data: { clickId: null },
    });
  });
});

describe('BookingCronService batches (B15)', () => {
  const now = new Date('2026-09-25T10:00:00.000Z');
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });
  afterEach(() => vi.useRealTimers());

  const completed = (id: string) =>
    booking({
      id,
      clientEmail: 'a@example.com',
      status: BookingStatus.COMPLETED,
      endAt: new Date('2026-09-25T06:00:00.000Z'),
    });
  const queued = (id: string) =>
    booking({
      id,
      clientEmail: 'a@example.com',
      startAt: new Date('2026-09-26T10:00:00.000Z'),
      clientNoticeAt: new Date('2026-09-25T09:59:00.000Z'),
      clientNoticeType: ClientNoticeType.CREATED,
    });

  /** Counts the transactions open at once. */
  function trackConcurrency({ db, database }: ReturnType<typeof setup>) {
    const state = { open: 0, max: 0 };
    database.$transaction.mockImplementation(
      async (callback: (tx: typeof db) => unknown) => {
        state.open += 1;
        state.max = Math.max(state.max, state.open);
        await Promise.resolve();
        try {
          return await callback(db);
        } finally {
          state.open -= 1;
        }
      },
    );
    return state;
  }

  it('review requests: reads at most 200 by end time and claims one visit at a time', async () => {
    const ctx = setup();
    const { service, db, events } = ctx;
    db.booking.findMany.mockResolvedValue([
      completed('b1'),
      completed('b2'),
      completed('b3'),
    ]);
    const concurrency = trackConcurrency(ctx);
    await service.sendReviewRequests();
    expect(db.booking.findMany.mock.calls[0][0]).toMatchObject({
      take: CRON_BATCH_SIZE,
      orderBy: [{ endAt: 'asc' }, { id: 'asc' }],
    });
    expect(events.reviewRequestDue).toHaveBeenCalledTimes(3);
    expect(concurrency.max).toBe(1);
  });

  it('review requests: one failing visit does not stop the rest', async () => {
    const { service, db, events } = setup();
    db.booking.findMany.mockResolvedValue([
      completed('b1'),
      completed('b2'),
      completed('b3'),
    ]);
    events.reviewRequestDue.mockImplementation(
      async (_tx: unknown, { id }: { id: string }) => {
        if (id === 'b2') throw new Error('db down');
      },
    );
    await service.sendReviewRequests();
    expect(events.reviewRequestDue.mock.calls.map(([, { id }]) => id)).toEqual(
      ['b1', 'b2', 'b3'],
    );
  });

  it('review requests: a full page is followed by the next one after its last visit', async () => {
    const { service, db } = setup();
    const page = Array.from({ length: CRON_BATCH_SIZE }, (_, index) =>
      completed(`b${String(index).padStart(3, '0')}`),
    );
    db.booking.findMany.mockResolvedValueOnce(page).mockResolvedValueOnce([]);
    await service.sendReviewRequests();
    expect(db.booking.findMany).toHaveBeenCalledTimes(2);
    const last = page[page.length - 1];
    expect(db.booking.findMany.mock.calls[1][0].where.AND).toEqual([
      {
        OR: [
          { endAt: { gt: last.endAt } },
          { endAt: last.endAt, id: { gt: last.id } },
        ],
      },
    ]);
  });

  it('client notices: reads at most 200 by due time, one claim at a time, past a failing one', async () => {
    const ctx = setup();
    const { service, db, events } = ctx;
    db.booking.findMany.mockResolvedValue([
      queued('b1'),
      queued('b2'),
      queued('b3'),
    ]);
    events.clientNoticeDue.mockImplementation(
      async (_tx: unknown, { id }: { id: string }) => {
        if (id === 'b2') throw new Error('db down');
      },
    );
    const concurrency = trackConcurrency(ctx);
    await service.sendClientNotices();
    expect(db.booking.findMany.mock.calls[0][0]).toMatchObject({
      take: CRON_BATCH_SIZE,
      orderBy: [{ clientNoticeAt: 'asc' }, { id: 'asc' }],
    });
    expect(events.clientNoticeDue).toHaveBeenCalledTimes(3);
    expect(concurrency.max).toBe(1);
  });
});
