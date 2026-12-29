import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { createTestCache } from '../../../shared/cache/testing/create-test-cache.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { BookingPagesService } from './booking-pages.service.js';

describe('BookingPagesService.listPublished', () => {
  const cache = createTestCache();
  const day = (n: number) => new Date(`2026-11-0${n}T00:00:00Z`);
  const own = [
    { slug: 'c', updatedAt: day(3) },
    { slug: 'a', updatedAt: day(1) },
  ];
  const networks = [
    {
      slug: 'set',
      updatedAt: day(2),
      locations: [
        { locationId: 'l1', location: { bookingSlug: 'centr', updatedAt: day(5) } },
        { locationId: 'l2', location: { bookingSlug: 'nemiga', updatedAt: day(1) } },
        { locationId: 'l3', location: { bookingSlug: 'own', updatedAt: day(1) } },
      ],
    },
  ];
  const findMany = vi.fn();
  const links = { ownPagePaths: vi.fn() };
  const service = new BookingPagesService(
    testDb({ bookingPage: { findMany } }),
    {} as never,
    {} as never,
    { publish: vi.fn() } as never,
    cache,
    {} as never,
    {} as never,
    links as never,
  );

  beforeEach(async () => {
    findMany.mockReset();
    findMany.mockImplementation(async ({ where }) =>
      where.scope === BookingPageScope.NETWORK ? networks : own,
    );
    links.ownPagePaths.mockResolvedValue(new Map([['l3', { pageId: 'p3', path: 'own-page' }]]));
    await cache.invalidate('booking-pages.public:all');
  });
  afterAll(() => cache.onModuleDestroy());

  it('selects only published pages of active, public locations', async () => {
    await service.listPublished(1, 10);
    const publicLocation = {
      deletedAt: null,
      brand: { deletedAt: null },
      bookingVisibility: 'PUBLIC',
    };
    expect(findMany).toHaveBeenCalledWith({
      where: { scope: 'LOCATION', status: 'PUBLISHED', location: publicLocation },
      select: { slug: true, updatedAt: true },
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          scope: 'NETWORK',
          status: 'PUBLISHED',
          locations: { some: { location: publicLocation } },
        },
      }),
    );
  });

  it('lists the network root and each member address without its own page, sorted', async () => {
    const { items } = await service.listPublished(1, 10);
    expect(items).toEqual([
      { slug: 'a', locationSlug: null, updatedAt: day(1) },
      { slug: 'c', locationSlug: null, updatedAt: day(3) },
      { slug: 'set', locationSlug: null, updatedAt: day(2) },
      { slug: 'set', locationSlug: 'centr', updatedAt: day(5) },
      { slug: 'set', locationSlug: 'nemiga', updatedAt: day(2) },
    ]);
    expect(links.ownPagePaths).toHaveBeenCalledWith(['l1', 'l2', 'l3']);
  });

  it('paginates the cached list and loads it once', async () => {
    const first = await service.listPublished(1, 2);
    const second = await service.listPublished(3, 2);
    expect(first.items.map((i) => i.slug)).toEqual(['a', 'c']);
    expect(second.items.map((i) => i.locationSlug)).toEqual(['nemiga']);
    expect(second.totalItems).toBe(5);
    expect((await service.listPublished(9, 2)).items).toEqual([]);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('reloads after a page mutation invalidates the list', async () => {
    await service.listPublished(1, 10);
    await service.invalidatePublicList();
    await service.listPublished(1, 10);
    expect(findMany).toHaveBeenCalledTimes(4);
  });
});
