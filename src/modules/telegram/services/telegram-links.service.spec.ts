import { ForbiddenException } from '@nestjs/common';
import { BusinessRole, TelegramLink, UserRole } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { linkRow } from '../testing/telegram-rows.js';
import { TelegramLinksService } from './telegram-links.service.js';

function setup(
  links: TelegramLink[],
  revoked: Record<string, number | null> = {},
) {
  const brands = {
    findActiveIds: vi.fn(
      async (ids: string[]) =>
        new Set(ids.filter((id) => id !== 'brand-deleted')),
    ),
  };
  const telegramLink = {
    findUnique: vi.fn(
      async ({ where }: { where: Partial<TelegramLink> }) =>
        links.find(
          (link) =>
            link.userId === where.userId ||
            link.telegramUserId === where.telegramUserId,
        ) ?? null,
    ),
    findMany: vi.fn(async () => links),
    updateMany: vi.fn(async () => ({ count: 1 })),
    deleteMany: vi.fn(async () => ({ count: 1 })),
  };
  const access = {
    userAccess: vi.fn(async (userId: string) => ({
      role: UserRole.USER,
      sessionsRevokedAt: revoked[userId] ?? null,
    })),
  };
  return {
    telegramLink,
    service: new TelegramLinksService(
      testDb({ telegramLink }),
      access as never,
      brands as never,
      {
        findActiveByIds: async ([id]: string[]) =>
          id === 'location-1' ? [{ id, brandId: 'brand-1' }] : [],
      } as never,
    ),
  };
}

const user = (brandId: string) => ({
  sub: 'user-1',
  role: UserRole.USER,
  brandMemberships: [],
  locationMemberships: [
    { brandId, locationId: 'location-1', role: BusinessRole.STAFF },
  ],
});
const REVOKED_LATER = Date.parse('2026-12-21T00:00:00Z');

describe('TelegramLinksService', () => {
  it.each([
    [null, 1],
    ['2026-12-24T10:59:00Z', 1],
    ['2026-12-24T11:30:00Z', 0],
  ])(
    'writes the last use at most once an hour: %s',
    async (lastUsedAt, writes) => {
      const link = linkRow({
        lastUsedAt: lastUsedAt ? new Date(lastUsedAt) : null,
      });
      const { service, telegramLink } = setup([link]);

      await service.markUsed(link, new Date('2026-12-24T12:00:00Z'));

      expect(telegramLink.updateMany).toHaveBeenCalledTimes(writes);
    },
  );

  it('gives a live link and hides one from before a password reset', async () => {
    const link = linkRow();
    await expect(setup([link]).service.findByUser('user-1')).resolves.toBe(
      link,
    );
    const { service } = setup([link], { 'user-1': REVOKED_LATER });
    await expect(service.findByUser('user-1')).resolves.toBeNull();
    await expect(service.findByTelegram(100n)).resolves.toBeNull();
  });

  it('keeps only live links of several people', async () => {
    const other = linkRow({ id: 'link-2', userId: 'user-2' });
    const { service } = setup([linkRow(), other], { 'user-1': REVOKED_LATER });
    await expect(service.findByUsers(['user-1', 'user-2'])).resolves.toEqual([
      other,
    ]);
    await expect(service.findByUsers([])).resolves.toEqual([]);
  });

  it('writes the contact only when it changed, and cuts a long name by characters', async () => {
    const { service, telegramLink } = setup([]);
    const link = linkRow();
    const same = {
      telegramUserId: 100n,
      chatId: 100n,
      username: 'olga',
      name: 'Ольга',
    };
    await expect(service.updateContact(link, same)).resolves.toBe(link);
    expect(telegramLink.updateMany).not.toHaveBeenCalled();

    const next = await service.updateContact(link, {
      ...same,
      username: null,
      name: '😀'.repeat(200),
    });
    expect(next).toMatchObject({ username: null, name: '😀'.repeat(130) });
    expect(telegramLink.updateMany).toHaveBeenCalledOnce();
  });

  it('chooses only a business the person has', async () => {
    const { service, telegramLink } = setup([linkRow()]);
    await expect(
      service.chooseBrand(user('brand-1'), 'brand-2'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await service.chooseBrand(user('brand-1'), 'brand-1');
    expect(telegramLink.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'link-1' },
      data: {
        currentBrandId: 'brand-1',
        recentBrandIds: ['brand-1'],
        currentLocationId: null,
        awaitedText: null,
        askedText: null,
        openedCardId: null,
        openedDay: null,
      },
    });
  });

  it('keeps five recent businesses, and the location when the same one is chosen again', async () => {
    const { service, telegramLink } = setup([
      linkRow({
        currentBrandId: 'brand-1',
        recentBrandIds: ['a', 'b', 'brand-1', 'c', 'd'],
      }),
    ]);
    await service.chooseBrand(user('brand-1'), 'brand-1');
    expect(telegramLink.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'link-1' },
      data: {
        currentBrandId: 'brand-1',
        recentBrandIds: ['brand-1', 'a', 'b', 'c', 'd'],
      },
    });
  });

  it('the business left behind is a recent one though it was never chosen by a press', async () => {
    const { service, telegramLink } = setup([
      linkRow({ currentBrandId: 'brand-0' }),
    ]);
    await service.chooseBrand(user('brand-1'), 'brand-1');
    expect(telegramLink.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recentBrandIds: ['brand-1', 'brand-0'],
        }),
      }),
    );
  });

  it('another location waits for no name', async () => {
    const { service, telegramLink } = setup([
      linkRow({ currentBrandId: 'brand-1', awaitedText: 'CLIENT' }),
    ]);
    await service.saveState(user('brand-1'), { locationId: 'location-1' });
    expect(telegramLink.updateMany).toHaveBeenCalledWith({
      where: { id: 'link-1' },
      data: { currentLocationId: 'location-1', awaitedText: null },
    });
  });

  it('remembers an opened screen without touching the rest', async () => {
    const { service, telegramLink } = setup([linkRow()]);
    const now = new Date('2026-12-29T09:00:00Z');
    await service.saveState(
      user('brand-1'),
      { screen: { awaitedText: 'CLIENT', askedText: null } },
      now,
    );
    expect(telegramLink.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'link-1' },
      data: {
        screenOpenedAt: now,
        awaitedText: 'CLIENT',
        askedText: null,
        openedCardId: null,
        openedDay: null,
      },
    });
  });

  it.each([
    ['the person does not work in', 'location-1', 'location-other'],
    ['that is deleted', 'location-deleted', 'location-deleted'],
  ])('refuses a location %s', async (_, own, locationId) => {
    const { service, telegramLink } = setup([linkRow()]);
    const person = user('brand-1');
    person.locationMemberships[0].locationId = own;
    await expect(
      service.saveState(person, { locationId }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(telegramLink.updateMany).not.toHaveBeenCalled();
  });

  it('a location of another business chooses that business, with nothing left of the previous one', async () => {
    const { service, telegramLink } = setup([
      linkRow({
        currentBrandId: 'brand-2',
        currentLocationId: 'location-9',
        askedText: 'Анна',
      }),
    ]);
    await service.saveState(user('brand-1'), { locationId: 'location-1' });
    expect(telegramLink.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'link-1' },
      data: {
        currentBrandId: 'brand-1',
        recentBrandIds: ['brand-1', 'brand-2'],
        currentLocationId: 'location-1',
        awaitedText: null,
        askedText: null,
        openedCardId: null,
        openedDay: null,
      },
    });
  });

  it('lets an administrator of Klendo choose any business that is not deleted', async () => {
    const { service, telegramLink } = setup([linkRow()]);
    const admin = {
      ...user('brand-1'),
      role: UserRole.ADMIN,
      permissions: { '*': ['*'] as ['*'] },
    };
    await expect(
      service.chooseBrand(admin, 'brand-deleted'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await service.chooseBrand(admin, 'brand-2');
    expect(telegramLink.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'link-1' },
      data: expect.objectContaining({ currentBrandId: 'brand-2' }),
    });
  });

  it('has no business to choose for without a link', async () => {
    await expect(
      setup([]).service.chooseBrand(user('brand-1'), 'brand-1'),
    ).rejects.toMatchObject({ errorCode: 'TELEGRAM_NOT_CONNECTED' });
  });
});
