import { Prisma } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { BookingSearchRequestDto } from '../../dto/booking-search-request.dto.js';
import { BookingSearchOrderBy } from '../../enums/booking-search-order-by.enum.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { BookingReadService } from './booking-read.service.js';

describe('Participant-scoped booking queries', () => {
  const db = {
    booking: { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn() },
    $transaction: vi.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
  };
  const service = new BookingReadService(testDb(db));
  const ownFilter = { items: { some: { staffId: 'anna' } } };

  beforeEach(() => {
    vi.clearAllMocks();
    db.booking.findMany.mockResolvedValue([]);
    db.booking.count.mockResolvedValue(0);
    db.booking.groupBy.mockResolvedValue([]);
  });

  it.each([
    { page: 2, pageSize: 10 },
    { page: 1, pageSize: 10, orderBy: BookingSearchOrderBy.PRICE },
  ])('scopes rows and totals before pagination for %j', async (dto) => {
    await service.search('location-1', dto as BookingSearchRequestDto, 'anna');
    const where = db.booking.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      locationId: 'location-1',
      deletedAt: null,
      items: ownFilter.items,
    });
    expect(db.booking.count).toHaveBeenCalledWith({ where });
  });

  it('intersects caller filters with mandatory participation', async () => {
    await service.search(
      'location-1',
      {
        page: 1,
        pageSize: 10,
        staffIds: ['boris'],
        clientId: 'client',
        search: 'Alice',
      } as BookingSearchRequestDto,
      'anna',
    );
    const where = db.booking.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual([
      { items: { some: { staffId: { in: ['boris'] } } } },
    ]);
    expect(where.items).toEqual(ownFilter.items);
    expect(where.clientId).toBe('client');
    expect(where.OR.length).toBeGreaterThan(0);
  });

  it.each(['1042', '№1042', '№ 1042'])(
    'searches a booking by serial number %s',
    async (search) => {
      await service.search('location-1', {
        page: 1,
        pageSize: 10,
        search,
      } as BookingSearchRequestDto);
      expect(db.booking.findMany.mock.calls[0][0].where.OR).toContainEqual({
        number: 1042,
      });
    },
  );

  it('applies the same mandatory participation to status counts', async () => {
    await service.getStatusCounts('location-1', 'anna');
    expect(db.booking.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ items: ownFilter.items }),
      }),
    );
  });

  it('leaves unrestricted queries unfiltered', async () => {
    await service.search('location-1', {
      page: 1,
      pageSize: 10,
    } as BookingSearchRequestDto);
    expect(db.booking.findMany.mock.calls[0][0].where.AND).toBeUndefined();
    expect(db.booking.findMany.mock.calls[0][0].where.items).toBeUndefined();
  });

  it('filters by inclusive calendar days in the location timezone', async () => {
    await service.search(
      'location-1',
      {
        page: 1,
        pageSize: 10,
        staffIds: ['boris'],
        startDateFrom: '2026-11-11',
        startDateTo: '2026-11-12',
        createdDateTo: '2026-11-10',
      } as BookingSearchRequestDto,
      undefined,
      'Europe/Minsk',
    );
    expect(db.booking.findMany.mock.calls[0][0].where.AND).toEqual([
      { items: { some: { staffId: { in: ['boris'] } } } },
      {
        startAt: {
          gte: new Date('2026-11-10T21:00:00.000Z'),
          lt: new Date('2026-11-12T21:00:00.000Z'),
        },
      },
      {
        createdAt: {
          gte: undefined,
          lt: new Date('2026-11-10T21:00:00.000Z'),
        },
      },
    ]);
  });
});

describe('BookingReadService.exportPage', () => {
  const db = {
    booking: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  };
  const service = new BookingReadService(testDb(db));

  beforeEach(() => {
    vi.clearAllMocks();
    db.booking.findMany.mockResolvedValue([]);
    db.$queryRaw.mockImplementation(async (strings: TemplateStringsArray, type: string) =>
      ({
        BookingStatus: ['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'],
        BookingChannel: ['PUBLIC_PAGE', 'WIDGET', 'MANUAL'],
        TrafficSource: ['DIRECT', 'VK', 'PHONE_CALL'],
      })[type]?.map((label) => ({ label })),
    );
  });

  it('reads the first page with the list filters and order', async () => {
    await service.exportPage(
      'location-1',
      { status: BookingStatus.CONFIRMED, orderBy: BookingSearchOrderBy.STATUS },
      undefined,
      null,
      500,
    );
    expect(db.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          locationId: 'location-1',
          deletedAt: null,
          status: BookingStatus.CONFIRMED,
        }),
        orderBy: [{ status: 'desc' }, { id: 'desc' }],
        take: 500,
      }),
    );
  });

  it('continues after the cursor values, enums in their Postgres order', async () => {
    await service.exportPage(
      'location-1',
      { orderBy: BookingSearchOrderBy.STATUS, orderDirection: OrderDirection.ASC },
      undefined,
      { id: 'b-7', status: BookingStatus.CANCELLED } as BookingWithItems,
      500,
    );
    const { where } = db.booking.findMany.mock.calls[0][0];
    expect(where.AND[1]).toEqual({
      OR: [
        { status: { in: ['COMPLETED', 'NO_SHOW'] } },
        { AND: [{ status: 'CANCELLED' }, { id: { gt: 'b-7' } }] },
      ],
    });
  });

  it('orders by the charged total in memory and reads the page in full', async () => {
    const prices = (id: string, ...amounts: string[]) => ({
      id,
      items: amounts.map((amount) => ({
        customPrice: null,
        chargedPrice: new Prisma.Decimal(amount),
      })),
    });
    db.booking.findMany
      .mockResolvedValueOnce([
        prices('a', '30'),
        prices('b', '10', '10'),
        prices('c', '20'),
        prices('d', '50'),
      ])
      .mockResolvedValueOnce([{ id: 'd' }, { id: 'a' }]);

    const page = await service.exportPage(
      'location-1',
      { orderBy: BookingSearchOrderBy.PRICE, orderDirection: OrderDirection.ASC },
      undefined,
      prices('c', '20') as unknown as BookingWithItems,
      2,
    );

    expect(db.booking.findMany.mock.calls[1][0].where).toEqual({
      id: { in: ['a', 'd'] },
    });
    expect(page.map((booking) => booking.id)).toEqual(['a', 'd']);
  });
});
