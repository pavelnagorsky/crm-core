import { Client } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { ACTIVE_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { CreateClientDto } from '../dto/create-client.dto.js';
import { UpdateClientDto } from '../dto/update-client.dto.js';
import { ClientsService } from './clients.service.js';

const actor = { id: 'user-1', name: 'Ольга', role: AuditActorRole.OWNER };
const acquiredAt = new Date('2026-11-20T09:00:00.000Z');

function stored(overrides: Partial<Client> = {}): Client {
  return {
    id: 'c1',
    brandId: 'brand-1',
    userId: null,
    firstName: 'Анна',
    lastName: 'Иванова',
    phone: '+375291112233',
    email: null,
    birthDate: null,
    birthMonthDay: null,
    gender: null,
    notes: null,
    servicesDiscountPercent: null,
    productsDiscountPercent: null,
    referredById: null,
    referredAt: null,
    referralRewardState: null,
    bannedAt: null,
    banReason: null,
    mailingsOptOutAt: null,
    acquisitionSource: null,
    acquisitionSourceDetail: null,
    acquisitionSourceFromBooking: false,
    acquisitionBookingId: null,
    acquiredAt: null,
    importedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function setup() {
  const db = {
    client: {
      create: vi.fn(async ({ data }) => stored(data)),
      update: vi.fn(async ({ data }) => stored(data)),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      groupBy: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      createManyAndReturn: vi.fn().mockResolvedValue([]),
    },
    $transaction: vi.fn((work: unknown) =>
      typeof work === 'function' ? work(db) : Promise.all(work as unknown[]),
    ),
  };
  const service = new ClientsService(
    testDb(db),
    { publish: vi.fn() } as never,
    {} as never,
  );
  return { db, service, tx: db as never };
}

describe('ClientsService.syncAcquisition', () => {
  const first = {
    bookingId: 'b1',
    source: TrafficSource.INSTAGRAM,
    detail: 'bio',
    acquiredAt,
    referredById: null,
  };

  it('a client without a source takes the first booking and its source', async () => {
    const { db, service, tx } = setup();
    db.client.findUnique.mockResolvedValue(stored());

    await inTransaction(tx, () => service.syncAcquisition('c1', first));

    expect(db.client.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'c1' },
      data: {
        acquisitionBookingId: 'b1',
        acquiredAt,
        acquisitionSource: TrafficSource.INSTAGRAM,
        acquisitionSourceDetail: 'bio',
        acquisitionSourceFromBooking: true,
      },
    });
  });

  it('keeps a source staff set on the profile', async () => {
    const { db, service, tx } = setup();
    db.client.findUnique.mockResolvedValue(
      stored({ acquisitionSource: TrafficSource.WALK_IN }),
    );

    await inTransaction(tx, () => service.syncAcquisition('c1', first));

    expect(db.client.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'c1' },
      data: { acquisitionBookingId: 'b1', acquiredAt },
    });
  });

  it('a source from the booking follows a corrected source of that booking', async () => {
    const { db, service, tx } = setup();
    db.client.findUnique.mockResolvedValue(
      stored({
        acquisitionBookingId: 'b1',
        acquiredAt,
        acquisitionSource: TrafficSource.VK,
        acquisitionSourceFromBooking: true,
      }),
    );

    await inTransaction(tx, () => service.syncAcquisition('c1', first));

    expect(db.client.update.mock.calls[0][0].data).toMatchObject({
      acquisitionSource: TrafficSource.INSTAGRAM,
      acquisitionSourceDetail: 'bio',
    });
  });

  it('writes nothing when the client is in sync already', async () => {
    const { db, service, tx } = setup();
    db.client.findUnique.mockResolvedValue(
      stored({
        acquisitionBookingId: 'b1',
        acquiredAt: new Date(acquiredAt),
        acquisitionSource: TrafficSource.INSTAGRAM,
        acquisitionSourceDetail: 'bio',
        acquisitionSourceFromBooking: true,
      }),
    );

    await inTransaction(tx, () => service.syncAcquisition('c1', first));

    expect(db.client.update).not.toHaveBeenCalled();
  });

  it('a client without bookings left loses the acquisition and the source it brought', async () => {
    const { db, service, tx } = setup();
    db.client.findUnique.mockResolvedValue(
      stored({
        acquisitionBookingId: 'b1',
        acquiredAt,
        acquisitionSource: TrafficSource.INSTAGRAM,
        acquisitionSourceDetail: 'bio',
        acquisitionSourceFromBooking: true,
      }),
    );

    await inTransaction(tx, () => service.syncAcquisition('c1', null));

    expect(db.client.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'c1' },
      data: {
        acquisitionBookingId: null,
        acquiredAt: null,
        acquisitionSource: null,
        acquisitionSourceDetail: null,
        acquisitionSourceFromBooking: false,
      },
    });
  });

  it('a manual source stays when the bookings are gone', async () => {
    const { db, service, tx } = setup();
    db.client.findUnique.mockResolvedValue(
      stored({
        acquisitionBookingId: 'b1',
        acquiredAt,
        acquisitionSource: TrafficSource.WALK_IN,
      }),
    );

    await inTransaction(tx, () => service.syncAcquisition('c1', null));

    expect(db.client.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'c1' },
      data: { acquisitionBookingId: null, acquiredAt: null },
    });
  });

  it('never acquires an imported client', async () => {
    const { db, service, tx } = setup();
    db.client.findUnique.mockResolvedValue(stored({ importedAt: acquiredAt }));

    await inTransaction(tx, () => service.syncAcquisition('c1', first));

    expect(db.client.update).not.toHaveBeenCalled();
  });
});

describe('ClientsService acquisition reads', () => {
  it('counts clients of an active brand acquired in the period by source', async () => {
    const { db, service } = setup();
    db.client.groupBy.mockResolvedValue([
      { acquisitionSource: 'VK', _count: { _all: 2 } },
      { acquisitionSource: null, _count: { _all: 1 } },
    ]);
    const from = new Date('2026-11-01T00:00:00.000Z');
    const to = new Date('2026-12-01T00:00:00.000Z');

    await expect(
      service.countAcquiredBySource('brand-1', from, to),
    ).resolves.toEqual([
      { source: 'VK', count: 2 },
      { source: null, count: 1 },
    ]);
    expect(db.client.groupBy).toHaveBeenCalledWith({
      by: ['acquisitionSource'],
      where: {
        brandId: 'brand-1',
        brand: ACTIVE_BRAND_WHERE,
        acquiredAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });
  });
});

describe('ClientsService acquisition source edits', () => {
  const base = {
    firstName: 'Анна',
    lastName: 'Иванова',
    phone: '+375291112233',
  };

  it('stores a source staff know on create', async () => {
    const { db, service } = setup();

    await service.create(
      'brand-1',
      {
        ...base,
        acquisitionSource: TrafficSource.WALK_IN,
        acquisitionSourceDetail: ' вывеска ',
      } as CreateClientDto,
      actor,
    );

    expect(db.client.create.mock.calls[0][0].data).toMatchObject({
      acquisitionSource: TrafficSource.WALK_IN,
      acquisitionSourceDetail: 'вывеска',
    });
  });

  it.each<
    [
      string,
      Partial<UpdateClientDto>,
      {
        acquisitionSource: TrafficSource | null;
        acquisitionSourceDetail: string | null;
      },
    ]
  >([
    [
      'keeps both when omitted',
      {},
      {
        acquisitionSource: TrafficSource.VK,
        acquisitionSourceDetail: 'группа',
      },
    ],
    [
      'drops the detail when the source changes alone',
      { acquisitionSource: TrafficSource.TELEGRAM },
      {
        acquisitionSource: TrafficSource.TELEGRAM,
        acquisitionSourceDetail: null,
      },
    ],
    [
      'takes a new detail with the source',
      {
        acquisitionSource: TrafficSource.TELEGRAM,
        acquisitionSourceDetail: 'канал',
      },
      {
        acquisitionSource: TrafficSource.TELEGRAM,
        acquisitionSourceDetail: 'канал',
      },
    ],
    [
      'changes the detail alone',
      { acquisitionSourceDetail: 'паблик' },
      {
        acquisitionSource: TrafficSource.VK,
        acquisitionSourceDetail: 'паблик',
      },
    ],
    [
      'clears both with a null source',
      { acquisitionSource: null },
      { acquisitionSource: null, acquisitionSourceDetail: null },
    ],
  ])('on update %s', async (_name, fields, expected) => {
    const { db, service } = setup();
    db.client.findFirst.mockResolvedValue(
      stored({
        acquisitionSource: TrafficSource.VK,
        acquisitionSourceDetail: 'группа',
      }),
    );

    await service.update(
      'brand-1',
      'c1',
      { ...base, ...fields } as UpdateClientDto,
      actor,
    );

    expect(db.client.update.mock.calls[0][0].data).toMatchObject(expected);
  });

  it('a source staff change stops following the first booking', async () => {
    const { db, service } = setup();
    db.client.findFirst.mockResolvedValue(
      stored({
        acquisitionSource: TrafficSource.VK,
        acquisitionSourceFromBooking: true,
      }),
    );

    await service.update(
      'brand-1',
      'c1',
      { ...base, acquisitionSource: TrafficSource.REFERRAL } as UpdateClientDto,
      actor,
    );

    expect(db.client.update.mock.calls[0][0].data).toMatchObject({
      acquisitionSource: TrafficSource.REFERRAL,
      acquisitionSourceFromBooking: false,
    });
  });

  it('a profile save with the same source keeps it following the booking', async () => {
    const { db, service } = setup();
    db.client.findFirst.mockResolvedValue(
      stored({
        acquisitionSource: TrafficSource.VK,
        acquisitionSourceFromBooking: true,
      }),
    );

    await service.update(
      'brand-1',
      'c1',
      { ...base, acquisitionSource: TrafficSource.VK } as UpdateClientDto,
      actor,
    );

    expect(db.client.update.mock.calls[0][0].data).not.toHaveProperty(
      'acquisitionSourceFromBooking',
    );
  });

  it('rejects a detail without a source', async () => {
    const { db, service } = setup();
    db.client.findFirst.mockResolvedValue(stored());

    await expect(
      service.update(
        'brand-1',
        'c1',
        { ...base, acquisitionSourceDetail: 'x' } as UpdateClientDto,
        actor,
      ),
    ).rejects.toMatchObject({
      errorCode: 'TRAFFIC_SOURCE_DETAIL_WITHOUT_SOURCE',
    });
    expect(db.client.update).not.toHaveBeenCalled();
  });
});

describe('ClientsService import and search', () => {
  it('marks imported clients so their first booking is not an acquisition', async () => {
    const { db, service } = setup();

    await service.insertImported(
      'brand-1',
      [
        {
          firstName: 'Анна',
          lastName: 'Иванова',
          phone: '+375291112233',
          email: null,
          birthDate: null,
          gender: null,
          notes: null,
          servicesDiscountPercent: null,
          productsDiscountPercent: null,
        },
      ],
      actor,
    );

    expect(
      db.client.createManyAndReturn.mock.calls[0][0].data[0],
    ).toMatchObject({ importedAt: expect.any(Date) });
  });
});

describe('ClientsService.resolveForBooking race', () => {
  it('reads the client a concurrent first booking created', async () => {
    const winner = stored({ id: 'winner' });
    const createMany = vi.fn().mockResolvedValue({ count: 0 });
    const findUniqueOrThrow = vi.fn().mockResolvedValue(winner);
    const tx = { client: { createMany, findUniqueOrThrow } };
    const service = new ClientsService(testDb(), {} as never, {} as never);

    await expect(
      inTransaction(tx, () =>
        service.resolveForBooking('brand-1', '+375291112233', 'Анна', ''),
      ),
    ).resolves.toBe(winner);
    expect(findUniqueOrThrow).toHaveBeenCalledWith({
      where: { brandId_phone: { brandId: 'brand-1', phone: '+375291112233' } },
    });
  });

  it('rethrows other errors', async () => {
    const tx = {
      client: { createMany: vi.fn().mockRejectedValue(new Error('down')) },
    };
    const service = new ClientsService(testDb(), {} as never, {} as never);
    await expect(
      inTransaction(tx, () =>
        service.resolveForBooking('brand-1', '+375291112233', 'Анна', ''),
      ),
    ).rejects.toThrow('down');
  });
});
