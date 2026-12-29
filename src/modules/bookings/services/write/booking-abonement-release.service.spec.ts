import { AbonementChoiceMode, Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { BookingAbonementReleaseService } from './booking-abonement-release.service.js';

type Item = BookingWithItems['items'][number];

function item(id: string, overrides: Partial<Item> = {}): Item {
  return {
    id,
    serviceTitle: `service ${id}`,
    staffName: 'Анна',
    startAt: new Date('2026-12-10T10:00:00.000Z'),
    listPrice: new Prisma.Decimal('60.00'),
    abonementAccountId: 'account-1',
    abonementCounterId: 'counter-1',
    ...overrides,
  } as Item;
}

function booking(id: string, items: Item[]): BookingWithItems {
  return { id, locationId: 'location-1', items } as unknown as BookingWithItems;
}

function setup(bookings: BookingWithItems[]) {
  const byId = new Map(bookings.map((value) => [value.id, value]));
  const tx = {
    $queryRaw: vi.fn(),
    booking: {
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => byId.get(where.id)),
      update: vi.fn(async ({ where }: { where: { id: string } }) => byId.get(where.id)),
    },
    bookingItem: { updateMany: vi.fn() },
  };
  const db = { $queryRaw: vi.fn(), bookingItem: { findMany: vi.fn() } };
  const repricing = { planRelease: vi.fn() };
  const events = { abonementReleased: vi.fn() };
  const service = new BookingAbonementReleaseService(
    testDb(db),
    repricing as never,
    events as never,
  );
  return { service, tx, db, repricing, events };
}

describe('BookingAbonementReleaseService', () => {
  it('takes the items off the abonement, prices them again and publishes the reason', async () => {
    const old = booking('booking-1', [
      item('cut'),
      item('wash', { abonementAccountId: 'other', abonementCounterId: 'other-counter' }),
    ]);
    const { service, tx, repricing, events } = setup([old]);
    tx.$queryRaw.mockResolvedValue([{ bookingId: 'booking-1', itemId: 'cut' }]);
    const itemUpdates = [
      {
        where: { id: 'cut' },
        data: { chargedPrice: new Prisma.Decimal('54.00') },
      },
    ];
    repricing.planRelease.mockResolvedValue({ itemUpdates, itemIds: ['cut'] });

    const released = await inTransaction(tx, () =>
      service.release({
        accountId: 'account-1',
        from: '2026-12-05',
        to: '2026-12-20',
        reason: 'FREEZE',
      }),
    );

    expect(repricing.planRelease).toHaveBeenCalledWith(old, new Set(['cut']));
    expect(tx.bookingItem.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['cut'] } },
      data: {
        abonementChoice: AbonementChoiceMode.NONE,
        abonementAccountId: null,
        abonementCounterId: null,
        abonementVisitPrice: null,
      },
    });
    expect(tx.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'booking-1' },
        data: { items: { update: itemUpdates } },
      }),
    );
    expect(events.abonementReleased).toHaveBeenCalledWith(old, old, 'FREEZE');
    expect(released).toEqual([
      {
        bookingId: 'booking-1',
        startAt: new Date('2026-12-10T10:00:00.000Z'),
        serviceTitle: 'service cut',
      },
    ]);
    // Range, statuses and the lock are in the SQL.
    const sql = tx.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(sql.sql).toContain('FOR UPDATE OF b');
    expect(sql.sql).toContain(`'PENDING', 'CONFIRMED'`);
    expect(sql.values).toEqual(expect.arrayContaining(['account-1', '2026-12-05', '2026-12-20']));
  });

  it('a booking that cannot be priced any more: the item costs its list price', async () => {
    const old = booking('booking-1', [item('cut')]);
    const { service, tx, repricing } = setup([old]);
    tx.$queryRaw.mockResolvedValue([{ bookingId: 'booking-1', itemId: 'cut' }]);
    repricing.planRelease.mockResolvedValue(null);
    await inTransaction(tx, () =>
      service.release({ accountId: 'account-1', reason: 'REFUND' }),
    );
    expect(tx.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          items: {
            update: [
              {
                where: { id: 'cut' },
                data: {
                  discountTotal: new Prisma.Decimal(0),
                  chargedPrice: new Prisma.Decimal('60.00'),
                  priceAdjustments: { deleteMany: {} },
                },
              },
            ],
          },
        },
      }),
    );
  });

  it('returns bookings earliest first, one row per booking', async () => {
    const late = booking('late', [item('a', { startAt: new Date('2026-12-20T10:00:00Z') })]);
    const early = booking('early', [
      item('b', { startAt: new Date('2026-12-11T11:00:00Z') }),
      item('c', { startAt: new Date('2026-12-11T10:00:00Z'), serviceTitle: 'Укладка' }),
    ]);
    const { service, tx, repricing } = setup([late, early]);
    tx.$queryRaw.mockResolvedValue([
      { bookingId: 'early', itemId: 'b' },
      { bookingId: 'early', itemId: 'c' },
      { bookingId: 'late', itemId: 'a' },
    ]);
    repricing.planRelease.mockResolvedValue({ itemUpdates: [], itemIds: [] });
    const released = await inTransaction(tx, () =>
      service.release({ accountId: 'account-1', reason: 'TRANSFER' }),
    );
    expect(released).toEqual([
      { bookingId: 'early', startAt: new Date('2026-12-11T10:00:00Z'), serviceTitle: 'service b, Укладка' },
      { bookingId: 'late', startAt: new Date('2026-12-20T10:00:00Z'), serviceTitle: 'service a' },
    ]);
  });

  it('nothing to release: no writes', async () => {
    const { service, tx, events } = setup([]);
    tx.$queryRaw.mockResolvedValue([]);
    expect(
      await inTransaction(tx, () =>
        service.release({ accountId: 'account-1', reason: 'SALE_VOIDED' }),
      ),
    ).toEqual([]);
    expect(tx.booking.update).not.toHaveBeenCalled();
    expect(events.abonementReleased).not.toHaveBeenCalled();
  });

  it('preview: the same bookings with the staff, without a lock', async () => {
    const { service, db } = setup([]);
    db.$queryRaw.mockResolvedValue([{ bookingId: 'booking-1', itemId: 'cut' }]);
    db.bookingItem.findMany.mockResolvedValue([
      {
        bookingId: 'booking-1',
        startAt: new Date('2026-12-10T10:00:00Z'),
        serviceTitle: 'Стрижка',
        staffName: 'Анна',
      },
    ]);
    expect(await service.preview('account-1', {})).toEqual([
      {
        bookingId: 'booking-1',
        startAt: new Date('2026-12-10T10:00:00Z'),
        serviceTitle: 'Стрижка',
        staffName: 'Анна',
      },
    ]);
    const sql = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(sql.sql).not.toContain('FOR UPDATE');
  });
});
