import { BookingClientNotice, BookingStatus, Prisma } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';

type Where = {
  bookingId: string;
  OR?: ({ knownVersion: null } | { knownVersion: { lt: number } })[];
};

/**
 * Unit tests of the notice subscribers: `BookingClientNotice` in memory behind the few Prisma calls
 * `BookingNoticeService` makes, a recording publisher, an inbox that remembers handled events and a
 * transaction that is the store itself.
 */
export function fakeNoticeStore() {
  const rows = new Map<string, BookingClientNotice>();
  const handled = new Set<string>();
  const publisher = new RecordingPublisher();

  const matches = (row: BookingClientNotice, where: Where): boolean =>
    row.bookingId === where.bookingId &&
    (!where.OR ||
      where.OR.some((condition) =>
        condition.knownVersion === null
          ? row.knownVersion === null
          : row.knownVersion !== null &&
            row.knownVersion < condition.knownVersion.lt,
      ));

  const blank = (bookingId: string): BookingClientNotice => ({
    bookingId,
    knownStatus: null,
    knownStartAt: null,
    knownTotal: null,
    knownStaffIds: null,
    knownVersion: null,
    dueAt: null,
    updatedAt: new Date(0),
  });

  const tx = {
    $executeRaw: vi.fn(),
    bookingClientNotice: {
      findUnique: vi.fn(
        async ({ where }: { where: { bookingId: string } }) =>
          rows.get(where.bookingId) ?? null,
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { bookingId: string };
          create: Partial<BookingClientNotice> & { bookingId: string };
          update: Partial<BookingClientNotice>;
        }) => {
          const current = rows.get(where.bookingId);
          const next = current
            ? { ...current, ...update }
            : { ...blank(where.bookingId), ...create };
          rows.set(where.bookingId, next);
          return next;
        },
      ),
      createMany: vi.fn(
        async ({
          data,
        }: {
          data: (Partial<BookingClientNotice> & { bookingId: string })[];
        }) => {
          let count = 0;
          for (const item of data) {
            if (rows.has(item.bookingId)) continue;
            rows.set(item.bookingId, { ...blank(item.bookingId), ...item });
            count++;
          }
          return { count };
        },
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: Where;
          data: Partial<BookingClientNotice>;
        }) => {
          let count = 0;
          for (const [id, row] of rows)
            if (matches(row, where)) {
              rows.set(id, { ...row, ...data });
              count++;
            }
          return { count };
        },
      ),
      findMany: vi.fn(
        async ({ where }: { where: { bookingId: { in: string[] } } }) =>
          [...rows.values()].filter((row) =>
            where.bookingId.in.includes(row.bookingId),
          ),
      ),
      deleteMany: vi.fn(async ({ where }: { where: { bookingId: string } }) => {
        const count = rows.delete(where.bookingId) ? 1 : 0;
        return { count };
      }),
    },
  };
  /** Like the real transaction: a thrown error undoes everything the callback wrote, the inbox mark too. */
  const db = {
    bookingClientNotice: tx.bookingClientNotice,
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => {
      const rowsBefore = new Map(rows);
      const handledBefore = new Set(handled);
      const publishedBefore = publisher.published.length;
      try {
        return await run(tx);
      } catch (error) {
        rows.clear();
        for (const [id, row] of rowsBefore) rows.set(id, row);
        handled.clear();
        for (const key of handledBefore) handled.add(key);
        publisher.published.length = publishedBefore;
        throw error;
      }
    }),
  };
  const inbox = {
    claim: vi.fn(async (message: { id: string }, queue: string) => {
      const key = `${queue}:${message.id}`;
      if (handled.has(key)) return false;
      handled.add(key);
      return true;
    }),
  };
  const notices = new BookingNoticeService(testDb(db), publisher.publisher);

  return {
    rows,
    handled,
    publisher,
    tx,
    db,
    inbox,
    notices,
    reset() {
      rows.clear();
      handled.clear();
      publisher.published.length = 0;
    },
    seed(row: Partial<BookingClientNotice> & { bookingId: string }) {
      rows.set(row.bookingId, { ...blank(row.bookingId), ...row });
    },
  };
}

/** A row where the client knows a confirmed booking of 45.00 at `startAt`, as of `version`. */
export function knownRow(
  startAt: Date,
  version: number,
  overrides: Partial<BookingClientNotice> = {},
): Partial<BookingClientNotice> & { bookingId: string } {
  return {
    bookingId: 'b1',
    knownStatus: BookingStatus.CONFIRMED,
    knownStartAt: startAt,
    knownTotal: new Prisma.Decimal('45.00'),
    knownStaffIds: ['s1'],
    knownVersion: version,
    ...overrides,
  };
}
