import {
  BookingStatus,
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  Prisma,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { BookingAbonementReadService } from '../../bookings/services/read/booking-abonement-read.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { certificateAccount } from '../../loyalty-certificates/testing/certificate.factory.js';
import {
  AbonementStarted,
  AbonementVisitWrittenOff,
} from '../events/abonement.events.js';
import { AccountPublication } from '../../loyalty-cabinet/interfaces/account-publication.interface.js';
import { AbonementVisitsService } from './abonement-visits.service.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };

interface Line {
  bookingItemId: string | null;
  accountId: string;
  kind: LoyaltyEntryKind;
  counterId: string | null;
}

/** A booking with one item on abonement a1 and an in-memory journal. */
function setup(options: { noShowSetting?: boolean; status?: LoyaltyAccountStatus; balance?: number } = {}) {
  const booking = {
    id: 'b1',
    locationId: 'l1',
    status: BookingStatus.CONFIRMED as BookingStatus,
    deletedAt: null as Date | null,
    location: { brandId: 'brand' },
    items: [
      {
        id: 'i1',
        locationId: 'l1',
        startAt: new Date('2026-12-01T10:00:00Z'),
        abonementAccountId: 'a1' as string | null,
        abonementCounterId: 'c1' as string | null,
        abonementVisitPrice: new Prisma.Decimal('45.00') as Prisma.Decimal | null,
        abonementNoShow: null as { writesOff: boolean } | null,
      },
    ],
  };
  const lines: Line[] = [];
  const counter = { balance: options.balance ?? 10 };
  const account = certificateAccount({
    id: 'a1',
    type: LoyaltyAccountType.ABONEMENT,
    status: options.status ?? LoyaltyAccountStatus.ACTIVE,
    validUntil: null,
  });
  const decisions = new Map<string, boolean>();
  const tx = {
    booking: {
      findUnique: vi.fn(async (..._args: unknown[]) => ({
        ...booking,
        items: booking.items.map((item) => ({
          ...item,
          abonementNoShow: decisions.has(item.id)
            ? { writesOff: decisions.get(item.id)! }
            : null,
        })),
      })),
    },
    loyaltyEntry: { findMany: vi.fn(async (..._args: unknown[]) => lines.map((line) => ({ ...line }))) },
    abonementNoShow: {
      createMany: vi.fn(async ({ data }: { data: { bookingItemId: string; writesOff: boolean }[] }) => {
        for (const row of data)
          if (!decisions.has(row.bookingItemId)) decisions.set(row.bookingItemId, row.writesOff);
        return { count: data.length };
      }),
      findMany: vi.fn(async (..._args: unknown[]) =>
        [...decisions].map(([bookingItemId, writesOff]) => ({ bookingItemId, writesOff })),
      ),
      deleteMany: vi.fn(async (..._args: unknown[]) => {
        decisions.clear();
        return { count: 1 };
      }),
    },
    abonementCounter: {
      findFirst: vi.fn(async (..._args: unknown[]) => ({ balance: counter.balance })),
      findUniqueOrThrow: vi.fn(async (..._args: unknown[]) => ({ balance: counter.balance })),
    },
  };
  const db = { ...tx, $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)) };
  const loyalty = {
    lockAbonementAccounts: vi.fn(async (..._args: unknown[]) => undefined),
    findAccount: vi.fn(async (..._args: unknown[]) => account),
    recordVisit: vi.fn(
      async (input: { bookingItemId: string; counterId: string }) => {
        lines.push({
          bookingItemId: input.bookingItemId,
          accountId: 'a1',
          kind: LoyaltyEntryKind.VISIT,
          counterId: input.counterId,
        });
        counter.balance -= 1;
        const started =
          lines.filter((line) => line.kind === LoyaltyEntryKind.VISIT)
            .length === 1;
        return {
          account: { ...account, validUntil: new Date('2027-01-30T00:00:00Z') },
          started,
        };
      },
    ),
    reverseVisit: vi.fn(async (input: { bookingItemId: string }) => {
      lines.push({
        bookingItemId: input.bookingItemId,
        accountId: 'a1',
        kind: LoyaltyEntryKind.VISIT_REVERSAL,
        counterId: 'c1',
      });
      counter.balance += 1;
      return { account, changed: true };
    }),
  };
  const brands = { abonementNoShowWritesOff: vi.fn(async (..._args: unknown[]) => options.noShowSetting ?? false) };
  const events = { publish: vi.fn() };
  const term = { expireIfDue: vi.fn(async (..._args: unknown[]) => null) };
  const reads = new BookingAbonementReadService(testDb(db));
  // One mock stands for the loyalty facade and the abonement ledger.
  const service = new AbonementVisitsService(
    testDb(db),
    loyalty as never,
    loyalty as never,
    brands as never,
    events as never,
    term as never,
    {
      findAbonementItems: (id: string) =>
        inTransaction(tx, () => reads.findWithItems(id)),
    } as never,
  );
  const published = () =>
    events.publish.mock.calls.map((call) => {
      const publication = call[2] as AccountPublication;
      return { type: publication.type.type, data: publication.data };
    });
  return { service, booking, lines, counter, loyalty, brands, events, term, decisions, published };
}

describe('AbonementVisitsService.syncBookingVisits', () => {
  it('writes the visit off a completed booking once; a repeat writes nothing', async () => {
    const t = setup();
    t.booking.status = BookingStatus.COMPLETED;
    await t.service.syncBookingVisits('b1', actor);
    await t.service.syncBookingVisits('b1', actor);
    expect(t.loyalty.recordVisit).toHaveBeenCalledTimes(1);
    expect(t.loyalty.recordVisit.mock.calls[0][0]).toMatchObject({
      accountId: 'a1',
      counterId: 'c1',
      bookingItemId: 'i1',
      occurredAt: new Date('2026-12-01T10:00:00Z'),
    });
    expect(t.counter.balance).toBe(9);
    expect(t.published()).toEqual([
      {
        type: AbonementStarted.type,
        data: { accountId: 'a1', validFrom: '2026-12-01', validUntil: '2027-01-30', reason: 'FIRST_VISIT' },
      },
      {
        type: AbonementVisitWrittenOff.type,
        data: { accountId: 'a1', counterId: 'c1', visits: -1, balance: 9, bookingId: 'b1' },
      },
    ]);
    expect(t.term.expireIfDue).toHaveBeenCalled();
  });

  it('gives the visit back when the booking leaves COMPLETED, in any event order', async () => {
    const t = setup();
    t.booking.status = BookingStatus.COMPLETED;
    await t.service.syncBookingVisits('b1', actor);
    t.booking.status = BookingStatus.CONFIRMED;
    await t.service.syncBookingVisits('b1', actor);
    await t.service.syncBookingVisits('b1', actor);
    expect(t.loyalty.reverseVisit).toHaveBeenCalledTimes(1);
    expect(t.counter.balance).toBe(10);
    expect(t.published().at(-1)).toEqual({
      type: AbonementVisitWrittenOff.type,
      data: { accountId: 'a1', counterId: 'c1', visits: 1, balance: 10, bookingId: 'b1' },
    });
    // Completed again: written off again, the term is not started twice.
    t.booking.status = BookingStatus.COMPLETED;
    await t.service.syncBookingVisits('b1', actor);
    expect(t.loyalty.recordVisit).toHaveBeenCalledTimes(2);
    expect(t.counter.balance).toBe(9);
  });

  it('a deleted booking gives its visit back', async () => {
    const t = setup();
    t.booking.status = BookingStatus.COMPLETED;
    await t.service.syncBookingVisits('b1', actor);
    t.booking.deletedAt = new Date();
    await t.service.syncBookingVisits('b1', actor);
    expect(t.counter.balance).toBe(10);
  });

  it('a no-show writes off by the brand setting at its first sync, and the decision stays', async () => {
    const t = setup({ noShowSetting: true });
    t.booking.status = BookingStatus.NO_SHOW;
    await t.service.syncBookingVisits('b1', actor);
    expect(t.decisions.get('i1')).toBe(true);
    expect(t.counter.balance).toBe(9);
    // The setting changes later: the decision of this no-show does not.
    t.brands.abonementNoShowWritesOff.mockResolvedValue(false);
    await t.service.syncBookingVisits('b1', actor);
    expect(t.brands.abonementNoShowWritesOff).toHaveBeenCalledTimes(1);
    expect(t.counter.balance).toBe(9);
  });

  it('a no-show without the setting writes nothing; leaving NO_SHOW drops the decision', async () => {
    const t = setup({ noShowSetting: false });
    t.booking.status = BookingStatus.NO_SHOW;
    await t.service.syncBookingVisits('b1', actor);
    expect(t.decisions.get('i1')).toBe(false);
    expect(t.loyalty.recordVisit).not.toHaveBeenCalled();
    t.booking.status = BookingStatus.CONFIRMED;
    await t.service.syncBookingVisits('b1', actor);
    expect(t.decisions.size).toBe(0);
  });

  it('a no-show that wrote off and is then completed keeps its one visit', async () => {
    const t = setup({ noShowSetting: true });
    t.booking.status = BookingStatus.NO_SHOW;
    await t.service.syncBookingVisits('b1', actor);
    t.booking.status = BookingStatus.COMPLETED;
    await t.service.syncBookingVisits('b1', actor);
    expect(t.loyalty.recordVisit).toHaveBeenCalledTimes(1);
    expect(t.loyalty.reverseVisit).not.toHaveBeenCalled();
    expect(t.counter.balance).toBe(9);
  });

  it('skips a visit the abonement cannot take (closed or no visits) without failing', async () => {
    const closed = setup({ status: LoyaltyAccountStatus.VOIDED });
    closed.booking.status = BookingStatus.COMPLETED;
    await closed.service.syncBookingVisits('b1', actor);
    expect(closed.loyalty.recordVisit).not.toHaveBeenCalled();
    const empty = setup({ balance: 0 });
    empty.booking.status = BookingStatus.COMPLETED;
    await empty.service.syncBookingVisits('b1', actor);
    expect(empty.loyalty.recordVisit).not.toHaveBeenCalled();
  });

  it('does nothing for a booking without abonements', async () => {
    const t = setup();
    t.booking.items[0].abonementAccountId = null;
    t.booking.items[0].abonementCounterId = null;
    t.booking.status = BookingStatus.COMPLETED;
    await t.service.syncBookingVisits('b1', actor);
    expect(t.loyalty.lockAbonementAccounts).not.toHaveBeenCalled();
  });
});
