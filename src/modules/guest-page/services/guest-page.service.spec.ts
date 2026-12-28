import { LoyaltyRewardType } from '@prisma/client';
import { GuestPageService } from './guest-page.service.js';

const NOW = new Date('2026-12-28T09:00:00Z');
const locations = [{ id: 'l1' }, { id: 'l2' }].map((location) => ({
  ...location,
  name: location.id,
  clientChangesEnabled: true,
  clientChangeNoticeMinutes: 60,
  reviewsEnabled: true,
}));
const past = {
  id: 'v1',
  locationId: 'l1',
  status: 'COMPLETED',
  startAt: new Date('2026-12-20T15:00:00Z'),
  endAt: new Date('2026-12-20T16:00:00Z'),
  deletedAt: null,
  partySize: 1,
  items: [{ serviceId: 'cut', service: { imageFile: null } }],
};
const level = {
  name: 'Серебро',
  rewardType: LoyaltyRewardType.BONUS,
  servicesPercent: '7.00',
  productsPercent: '0.00',
  reviewOn: null,
};

function setup({
  client = { id: 'c1' } as object | null,
  isPaid = true,
  hasLevels = true,
} = {}) {
  const service = new GuestPageService(
    { resolveOwn: vi.fn().mockResolvedValue('+375291112233') } as never,
    {
      findPublishedBySlug: vi.fn().mockResolvedValue({
        page: { location: { id: 'l1', brandId: 'b1' }, locations: [] },
      }),
    } as never,
    {
      pathsByLocation: vi
        .fn()
        .mockResolvedValue(new Map([['l1', { pageId: 'p1', path: 'lokon' }]])),
      performersShown: vi.fn().mockResolvedValue(new Map()),
    } as never,
    {
      openLocationIds: vi.fn().mockResolvedValue(new Set(['l1', 'l2'])),
    } as never,
    { isOnlineBookingOpen: vi.fn().mockResolvedValue(isPaid) } as never,
    {
      findByPhoneForBooking: vi
        .fn()
        .mockResolvedValue(
          client && { brandId: 'b1', bannedAt: null, ...client },
        ),
    } as never,
    { listByBrand: vi.fn().mockResolvedValue(locations) } as never,
    {
      current: vi.fn().mockResolvedValue([]),
      completedSince: vi.fn().mockResolvedValue([past]),
    } as never,
    { generateClientToken: (id: string) => `key-${id}` } as never,
    {
      bookableServiceIds: vi.fn().mockResolvedValue(new Set(['cut'])),
    } as never,
    { findReviewedBookingIds: vi.fn().mockResolvedValue(new Set()) } as never,
    {
      of: vi
        .fn()
        .mockResolvedValue({ balance: 120, burnOn: null, level, hasLevels }),
    } as never,
    {
      usableForClient: vi.fn().mockResolvedValue([
        { name: 'Во всех', locationIds: ['l1', 'l2'] },
        { name: 'В одном', locationIds: ['l2'] },
      ]),
    } as never,
    { findUsableForClient: vi.fn().mockResolvedValue([]) } as never,
  );
  return service.find('lokon', 'token', NOW);
}

describe('GuestPageService', () => {
  it('says that the business has no client with this phone and shows nothing', async () => {
    const page = await setup({ client: null });

    expect(page).toMatchObject({
      known: false,
      canBook: true,
      history: [],
      bonus: null,
      abonements: [],
    });
  });

  it('gives the visits, the bonuses with the level and where an abonement works', async () => {
    const page = await setup();

    expect(page).toMatchObject({
      known: true,
      canBook: true,
      history: [{ id: 'v1', rebookPath: 'lokon' }],
      bonus: { balance: 120, servicesPercent: '7.00' },
      level: { name: 'Серебро' },
      abonements: [
        { name: 'Во всех', locationIds: null },
        { name: 'В одном', locationIds: ['l2'] },
      ],
    });
    expect(page.locations.map(({ id }) => id)).toEqual(['l1', 'l2']);
  });

  it.each([
    ['banned client', { client: { id: 'c1', bannedAt: NOW } }],
    ['unpaid business', { isPaid: false }],
  ])('closes booking and «Повторить» for a %s', async (_, options) => {
    const page = await setup(options);

    expect(page.canBook).toBe(false);
    expect(page.history[0].rebookPath).toBeNull();
  });

  it('names no level when the program has only one', async () => {
    const page = await setup({ hasLevels: false });

    expect(page.bonus).not.toBeNull();
    expect(page.level).toBeNull();
  });
});
