import { BrandsWithoutSubscriptionService } from './brands-without-subscription.service.js';

const brand = (id: string, day: number, deletedAt: Date | null = null) => ({
  id,
  name: `Бизнес ${id}`,
  createdAt: new Date(2026, 10, day),
  deletedAt,
});
const owner = { id: 'u1', name: 'Анна', email: 'a@example.com', phone: null };

function setup() {
  const brands = {
    findMany: vi.fn(async (_ids?: string[]) => [
      brand('old', 1),
      brand('new', 9),
      brand('subscribed', 5),
      brand('deleted', 7, new Date()),
      brand('middle', 5),
    ]),
  };
  const access = {
    findOwnerIdsByBrands: vi.fn(async () => new Map([['new', ['u1']]])),
  };
  const users = { contacts: vi.fn(async () => [owner]) };
  const service = new BrandsWithoutSubscriptionService(
    { findBrandIds: async () => new Set(['subscribed']) } as never,
    { searchBrandIds: async () => ['new'] } as never,
    brands as never,
    access as never,
    users as never,
  );
  return { service, brands, access };
}

describe('BrandsWithoutSubscriptionService', () => {
  it('the newest first, without deleted ones, a page with its owners', async () => {
    const { service, access } = setup();
    const page = await service.search({ page: 1, pageSize: 2 });
    expect(page.totalItems).toBe(3);
    expect(page.items.map(({ brandId }) => brandId)).toEqual(['new', 'middle']);
    expect(page.items.map(({ owners }) => owners)).toEqual([[owner], []]);
    expect(access.findOwnerIdsByBrands).toHaveBeenCalledWith(['new', 'middle']);
    const next = await service.search({ page: 2, pageSize: 2 });
    expect(next.items.map(({ brandId }) => brandId)).toEqual(['old']);
  });

  it('asks only for the businesses that were found', async () => {
    const { service, brands } = setup();
    await service.search({ page: 1, pageSize: 20, search: 'анна' });
    expect(brands.findMany).toHaveBeenCalledWith(['new']);
  });
});
