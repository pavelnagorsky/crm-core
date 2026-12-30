import { ConfigService } from '@nestjs/config';
import { BusinessRole, UserRole } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { UserAccess } from '../../access/interfaces/user-access.interface.js';
import { AiAllowance } from '../../ai-allowance/interfaces/ai-allowance.interface.js';
import { BrandClosedReason } from '../../billing/enums/brand-closed-reason.enum.js';
import { linkRow, NOW } from '../testing/telegram-rows.js';
import { TelegramCabinetLinks } from './telegram-cabinet-links.service.js';
import { TelegramSessionService } from './telegram-session.service.js';

const NAMES = new Map([
  ['brand-1', 'Локон'],
  ['brand-2', 'Аура'],
  ['brand-3', 'Бывший'],
]);
const { READ, WRITE } = PermissionAccess;

/** An owner of brand-1 with two locations; a master in a location of brand-2. */
function access(brands: string[]): UserAccess {
  const own = brands.includes('brand-1');
  const works = brands.includes('brand-2');
  return {
    role: UserRole.USER,
    sessionsRevokedAt: null,
    signedOutAt: null,
    brandMemberships: own
      ? [{ brandId: 'brand-1', role: BusinessRole.OWNER }]
      : [],
    locationMemberships: [
      ...(own
        ? ['l-1', 'l-2'].map((locationId) => ({
            brandId: 'brand-1',
            locationId,
            role: BusinessRole.OWNER,
          }))
        : []),
      ...(works
        ? [
            {
              brandId: 'brand-2',
              locationId: 'l-3',
              role: BusinessRole.STAFF,
            },
          ]
        : []),
    ],
    permissions: {
      ...(own && {
        'G:brand-1': { [Claim.CLIENT]: READ },
        'L:l-1': {
          [Claim.BOOKING]: READ,
          [Claim.CALENDAR_BLOCKS]: WRITE,
          [Claim.ANALYTICS_LOCATION]: READ,
        },
        'L:l-2': {},
      }),
      ...(works && {
        'L:l-3': {
          [Claim.BOOKING_OWN]: READ,
          [Claim.CALENDAR_BLOCKS_OWN]: WRITE,
        },
      }),
    },
  };
}

function setup(
  options: {
    brands?: string[];
    currentBrandId?: string | null;
    closed?: BrandClosedReason;
    userAccess?: UserAccess | null;
    user?: { firstName: string | null; lastName: string | null };
    linkName?: string;
    allowance?: AiAllowance;
  } = {},
) {
  const link = linkRow({
    currentBrandId: options.currentBrandId ?? null,
    ...(options.linkName && { name: options.linkName }),
  });
  const links = {
    findByTelegram: vi.fn().mockResolvedValue(link),
    updateContact: vi.fn().mockResolvedValue(link),
    markUsed: vi.fn().mockResolvedValue(undefined),
    replaceLostBrand: vi.fn().mockResolvedValue(true),
  };
  const auth = { issueShortAccessToken: vi.fn().mockResolvedValue('jwt') };
  const service = new TelegramSessionService(
    links as never,
    {
      userAccess: async () =>
        options.userAccess === undefined
          ? access(options.brands ?? ['brand-1', 'brand-2'])
          : options.userAccess,
    } as never,
    auth as never,
    {
      findById: async () =>
        options.user ?? { firstName: 'Ольга', lastName: 'Ким' },
    } as never,
    {
      findNames: async () => NAMES,
      findName: async (id: string) => NAMES.get(id) ?? null,
      findActiveIds: async (ids: string[]) =>
        new Set(ids.filter((id) => id !== 'brand-3')),
    } as never,
    {
      listByBrand: async (brandId: string) => [
        {
          id: `${brandId}-l`,
          name: 'Центр',
          timezone: 'Europe/Minsk',
          createdAt: NOW,
        },
      ],
      findActiveByIds: async (ids: string[]) =>
        ids.map((id) => ({
          id,
          name: id,
          timezone: 'Asia/Vladivostok',
          createdAt: NOW,
        })),
    } as never,
    {
      accessProfilesForUser: async () => [{ id: 'staff-3', locationId: 'l-3' }],
    } as never,
    { closedReason: async () => options.closed ?? null } as never,
    new TelegramCabinetLinks(
      new ConfigService({ frontend: { domain: 'https://klendo.by' } }),
    ),
    {
      view: async () => options.allowance ?? { on: false, allowance: null },
    } as never,
  );
  return { service, link, links, auth };
}

describe('TelegramSessionService', () => {
  it.each([
    [{ firstName: 'Иван ', lastName: null }, 'Иван', 'Иван'],
    [{ firstName: ' Иван ', lastName: ' Иванов' }, 'Иван', 'Иван Иванов'],
    [
      { firstName: 'Анна  Мария', lastName: 'Ким' },
      'Анна Мария',
      'Анна Мария Ким',
    ],
    [{ firstName: ' ', lastName: '' }, 'Из Telegram', 'Из Telegram'],
  ])('names without stray spaces: %j', async (user, firstName, name) => {
    const { service, link } = setup({ user, linkName: 'Из  Telegram ' });
    await expect(service.build(link, NOW)).resolves.toMatchObject({
      person: { firstName, name },
    });
  });

  it('gives the person, the businesses and the rights of the chosen one', async () => {
    const { service, link, auth } = setup({ currentBrandId: 'brand-1' });
    await expect(service.build(link, NOW)).resolves.toEqual({
      accessToken: 'jwt',
      person: { firstName: 'Ольга', name: 'Ольга Ким' },
      admin: false,
      brands: [
        {
          id: 'brand-2',
          name: 'Аура',
          owner: false,
          closed: null,
          billingUrl: 'https://klendo.by/app/brands/brand-2/billing',
        },
        {
          id: 'brand-1',
          name: 'Локон',
          owner: true,
          closed: null,
          billingUrl: 'https://klendo.by/app/brands/brand-1/billing',
        },
      ],
      lostBrand: null,
      currentBrandId: 'brand-1',
      // l-2 has no rights at all, so it is not shown.
      locations: [
        {
          id: 'l-1',
          name: 'l-1',
          timezone: 'Asia/Vladivostok',
          today: '2026-12-24',
          can: {
            bookings: 'ALL',
            // Rights without a staff card: there is no own time.
            closeOwnTime: false,
            closeAnyTime: true,
            book: false,
            bookAnyone: false,
            revenue: true,
            clients: true,
            invite: true,
            earnings: false,
            stock: false,
          },
          calendarUrl: 'https://klendo.by/app/locations/l-1/calendar',
          staffId: null,
        },
      ],
      currentLocationId: null,
      recentBrands: [],
      awaitedText: null,
      askedText: null,
      menuVersion: 0,
      assistant: { on: false, allowance: null },
      links: {
        cabinet: 'https://klendo.by/app',
        notifications:
          'https://klendo.by/app/locations/l-1/notifications?tab=mine',
        support: 'https://t.me/klendo_support_bot',
      },
    });
    expect(auth.issueShortAccessToken).toHaveBeenCalledWith('user-1', 600);
  });

  it.each([
    ['11:51', 'CLIENT', 'Анна'],
    ['11:49', null, null],
  ])(
    'remembers a screen opened at %s for ten minutes, and a location the person still has',
    async (time, awaitedText, askedText) => {
      const { service, link } = setup({ currentBrandId: 'brand-1' });
      Object.assign(link, {
        currentLocationId: 'l-1',
        screenOpenedAt: new Date(`2026-12-24T${time}:00Z`),
        awaitedText: 'CLIENT',
        askedText: 'Анна',
      });
      await expect(service.build(link, NOW)).resolves.toMatchObject({
        currentLocationId: 'l-1',
        awaitedText,
        askedText,
      });
      // The screen of a business the person has lost.
      await expect(
        service.build({ ...link, currentBrandId: 'lost' }, NOW),
      ).resolves.toMatchObject({ awaitedText: null, askedText: null });
      link.currentLocationId = 'lost';
      await expect(service.build(link, NOW)).resolves.toMatchObject({
        currentLocationId: null,
      });
    },
  );

  it('tells what is used of the AI', async () => {
    const used = { used: 5, limit: 100, renewsOn: '2027-01-01' };
    const { service, link } = setup({
      currentBrandId: 'brand-1',
      allowance: { on: true, allowance: used },
    });
    const { assistant } = await service.build(link, NOW);
    expect(assistant).toEqual({ on: true, allowance: used });
  });

  it('chooses the only business by itself; the day is the one of the location', async () => {
    const { service, link } = setup({ brands: ['brand-2'] });
    const session = await service.build(link, new Date('2026-12-24T15:00:00Z'));
    expect(session.currentBrandId).toBe('brand-2');
    expect(session.locations).toEqual([
      expect.objectContaining({
        today: '2026-12-25',
        can: {
          bookings: 'OWN',
          closeOwnTime: true,
          closeAnyTime: false,
          book: false,
          bookAnyone: false,
          revenue: false,
          clients: false,
          invite: false,
          earnings: false,
          stock: false,
        },
        staffId: 'staff-3',
      }),
    ]);
  });

  it('asks to choose among several businesses', async () => {
    const { service, link } = setup();
    await expect(service.build(link, NOW)).resolves.toMatchObject({
      currentBrandId: null,
      lostBrand: null,
      locations: [],
    });
  });

  it('names a lost business until another one is chosen', async () => {
    const { service, link, links } = setup({ currentBrandId: 'brand-3' });
    for (let i = 0; i < 2; i++)
      await expect(service.build(link, NOW)).resolves.toMatchObject({
        currentBrandId: null,
        lostBrand: 'Бывший',
      });
    expect(links.replaceLostBrand).not.toHaveBeenCalled();
  });

  it('chooses the only business left and names the lost one once', async () => {
    const { service, link, links } = setup({
      brands: ['brand-2'],
      currentBrandId: 'brand-3',
    });
    await expect(service.build(link, NOW)).resolves.toMatchObject({
      currentBrandId: 'brand-2',
      lostBrand: 'Бывший',
    });
    expect(links.replaceLostBrand).toHaveBeenCalledWith(
      'link-1',
      'brand-3',
      'brand-2',
    );
    // A parallel update has said it already.
    links.replaceLostBrand.mockResolvedValue(false);
    await expect(service.build(link, NOW)).resolves.toMatchObject({
      currentBrandId: 'brand-2',
      lostBrand: null,
    });
  });

  it('works for a person removed from every business', async () => {
    const { service, link } = setup({ brands: [], currentBrandId: 'brand-3' });
    await expect(service.build(link, NOW)).resolves.toMatchObject({
      brands: [],
      currentBrandId: null,
      lostBrand: 'Бывший',
      links: { notifications: 'https://klendo.by/app' },
    });
  });

  it('hides the locations of a closed business and says why it is closed', async () => {
    const { service, link } = setup({
      currentBrandId: 'brand-1',
      closed: BrandClosedReason.UNPAID,
    });
    const session = await service.build(link, NOW);
    expect(session.locations).toEqual([]);
    expect(session.brands[1].closed).toBe('UNPAID');
    expect(session.links.notifications).toContain('/locations/l-1/');
  });

  const administrator = (brands: string[]): UserAccess => ({
    ...access(brands),
    role: UserRole.ADMIN,
    permissions: { '*': ['*'] },
  });

  it('opens any chosen business for an administrator of Klendo, a closed one too', async () => {
    const { service, link } = setup({
      userAccess: administrator(['brand-1']),
      currentBrandId: 'brand-2',
      closed: BrandClosedReason.UNPAID,
    });
    await expect(service.build(link, NOW)).resolves.toMatchObject({
      admin: true,
      brands: [
        { id: 'brand-2', name: 'Аура', owner: false, closed: null },
        { id: 'brand-1', name: 'Локон', owner: true, closed: null },
      ],
      currentBrandId: 'brand-2',
      lostBrand: null,
      locations: [
        {
          id: 'brand-2-l',
          can: { bookings: 'ALL', closeOwnTime: false, revenue: true },
        },
      ],
    });
  });

  it('gives an administrator the recent businesses that still work', async () => {
    const { service, link } = setup({ userAccess: administrator([]) });
    link.recentBrandIds = ['brand-2', 'brand-3', 'brand-1'];
    await expect(service.build(link, NOW)).resolves.toMatchObject({
      recentBrands: [
        { id: 'brand-2', name: 'Аура' },
        { id: 'brand-1', name: 'Локон' },
      ],
    });
  });

  it('tells an administrator that the chosen business was deleted', async () => {
    const { service, link } = setup({
      userAccess: administrator([]),
      currentBrandId: 'brand-3',
    });
    await expect(service.build(link, NOW)).resolves.toMatchObject({
      admin: true,
      brands: [],
      currentBrandId: null,
      lostBrand: 'Бывший',
    });
  });

  it('answers 404 without a live link', async () => {
    const contact = {
      telegramUserId: 100n,
      chatId: 100n,
      username: null,
      name: 'Ольга',
    };
    const absent = setup();
    absent.links.findByTelegram.mockResolvedValue(null);
    await expect(absent.service.open(contact, NOW)).rejects.toMatchObject({
      errorCode: 'TELEGRAM_NOT_CONNECTED',
      status: 404,
    });
  });
});
