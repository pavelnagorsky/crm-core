import { Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { ClientActivitySnapshot } from '../../bookings/interfaces/client-activity-snapshot.interface.js';
import { ClientActivityService } from './client-activity.service.js';

const NOW = new Date('2026-12-08T10:00:00.000Z');

function snapshot(
  overrides: Partial<ClientActivitySnapshot> = {},
): ClientActivitySnapshot {
  return {
    visitsCount: 3,
    firstVisitAt: new Date('2026-09-01T09:00:00.000Z'),
    lastVisitAt: new Date('2026-10-31T09:00:00.000Z'),
    firstVisitDay: '2026-09-01',
    lastVisitDay: '2026-10-31',
    lastVisitLocationId: 'l1',
    lastStaffId: 's1',
    lastStaffName: 'Ольга',
    favouriteStaffId: 's2',
    nextBookingAt: null,
    nextBookingId: null,
    nextBookingLocationId: null,
    ...overrides,
  };
}

function setup(existing: string[] = ['c1', 'c2']) {
  const tx = {
    $executeRaw: vi.fn(),
    client: {
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        existing.includes(where.id) ? { brandId: 'brand-1' } : null,
      ),
    },
    clientActivity: { upsert: vi.fn() },
    clientSpend: { deleteMany: vi.fn(), upsert: vi.fn() },
  };
  const bookings = { activitySnapshot: vi.fn().mockResolvedValue(snapshot()) };
  const orders = {
    spendByCurrency: vi
      .fn()
      .mockResolvedValue([{ currency: 'BYN', total: new Prisma.Decimal('150') }]),
  };
  const service = new ClientActivityService(
    testDb(),
    bookings as never,
    orders as never,
  );
  return { service, tx, bookings };
}

describe('ClientActivityService.sync', () => {
  it('writes the visits, the segment days and the money of each client once, in id order', async () => {
    const { service, tx, bookings } = setup();

    const synced = await inTransaction(tx, () =>
      service.sync(['c2', null, 'c1', 'c2'], NOW),
    );

    expect(synced).toEqual(['c1', 'c2']);
    expect(bookings.activitySnapshot.mock.calls.map(([id]) => id)).toEqual([
      'c1',
      'c2',
    ]);
    const [{ create }] = tx.clientActivity.upsert.mock.calls[0];
    expect(create).toMatchObject({
      clientId: 'c1',
      brandId: 'brand-1',
      visitsCount: 3,
      favouriteStaffId: 's2',
      avgIntervalDays: 30,
      firstVisitDay: new Date('2026-09-01T00:00:00.000Z'),
      lastVisitDay: new Date('2026-10-31T00:00:00.000Z'),
      sleepingFrom: new Date('2026-12-30T00:00:00.000Z'),
      goneFrom: new Date('2027-04-29T00:00:00.000Z'),
      syncedAt: NOW,
    });
    expect(tx.clientSpend.deleteMany).toHaveBeenCalledWith({
      where: { clientId: 'c1', currency: { notIn: ['BYN'] } },
    });
    expect(tx.clientSpend.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { clientId: 'c1', currency: 'BYN', total: new Prisma.Decimal('150') },
      }),
    );
  });

  it('skips a deleted client', async () => {
    const { service, tx } = setup(['c1']);
    expect(await inTransaction(tx, () => service.sync(['gone'], NOW))).toEqual(
      [],
    );
    expect(tx.clientActivity.upsert).not.toHaveBeenCalled();
  });
});
