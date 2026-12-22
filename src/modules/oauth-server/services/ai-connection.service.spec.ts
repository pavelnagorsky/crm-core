import { NotFoundException } from '@nestjs/common';
import { AiConnectionKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { LocationService } from '../../location/services/location.service.js';
import { UserService } from '../../user/services/user.service.js';
import { AiConnectionSearchRequestDto } from '../dto/ai-connection-search-request.dto.js';
import { aiConnectionRow } from '../testing/ai-connection-row.js';
import { createFakeOAuthDb } from '../testing/fake-oauth-db.js';
import { AiConnectionService } from './ai-connection.service.js';

const NOW = new Date('2026-12-22T10:00:00.000Z');
const DAY_MS = 24 * 60 * 60_000;
const PAGE = { page: 1, pageSize: 20 } as AiConnectionSearchRequestDto;

function setup() {
  const db = createFakeOAuthDb();
  db.connections.push(
    aiConnectionRow({ id: 'own' }),
    aiConnectionRow({ id: 'colleague', userId: 'user-2' }),
    aiConnectionRow({
      id: 'revoked',
      revokedAt: new Date(NOW.getTime() - DAY_MS),
    }),
    aiConnectionRow({ id: 'other-brand', brandId: 'brand-2' }),
    aiConnectionRow({
      id: 'platform',
      kind: AiConnectionKind.PLATFORM,
      brandId: null,
      lastUsedAt: new Date(NOW.getTime() - 5 * DAY_MS),
      expiresAt: new Date(NOW.getTime() + 60 * DAY_MS),
    }),
    aiConnectionRow({
      id: 'platform-ended',
      kind: AiConnectionKind.PLATFORM,
      brandId: null,
      expiresAt: NOW,
    }),
  );
  db.links.push(
    { connectionId: 'own', locationId: 'loc-1' },
    { connectionId: 'own', locationId: 'loc-2' },
    { connectionId: 'colleague', locationId: 'loc-2' },
  );
  const cache = { invalidate: vi.fn(async () => undefined) };
  const users = {
    findAccessParticipants: vi.fn(async () => [
      {
        id: 'user-1',
        firstName: 'Анна',
        lastName: 'Ковалёва',
        email: 'a@x.by',
      },
      { id: 'user-2', firstName: 'Олег', lastName: null, email: null },
    ]),
  };
  const locations = {
    listByBrand: vi.fn(async () => [{ id: 'loc-1' }, { id: 'loc-2' }]),
    findNames: vi.fn(
      async () =>
        new Map([
          ['loc-1', 'Центр'],
          ['loc-2', 'Восток'],
        ]),
    ),
  };
  const service = new AiConnectionService(
    db as unknown as DatabaseService,
    cache as unknown as AppCacheService,
    users as unknown as UserService,
    locations as unknown as LocationService,
  );
  return { db, cache, service };
}

describe('AiConnectionService lists', () => {
  it('lists only the person own working connections of the brand', async () => {
    const { service } = setup();
    const { items, totalItems } = await service.listForBrand(
      'brand-1',
      'user-1',
      PAGE,
      NOW,
    );
    expect(totalItems).toBe(1);
    expect(items[0]).toMatchObject({
      connection: { id: 'own' },
      user: { name: 'Анна Ковалёва', email: 'a@x.by' },
      locations: [
        { id: 'loc-2', name: 'Восток' },
        { id: 'loc-1', name: 'Центр' },
      ],
      allLocations: true,
      disconnectsAt: null,
    });
  });

  it('lists everyone working connections of the brand for a manager', async () => {
    const { service } = setup();
    const { items, totalItems } = await service.listForBrand(
      'brand-1',
      null,
      PAGE,
      NOW,
    );
    expect(totalItems).toBe(2);
    expect(
      items.map((item) => [item.connection.id, item.allLocations]),
    ).toEqual([
      ['own', true],
      ['colleague', false],
    ]);
  });

  it('lists platform connections with the day the cleanup stops them', async () => {
    const { service } = setup();
    const { items } = await service.listPlatform(PAGE, NOW);
    expect(items.map((item) => item.connection.id)).toEqual(['platform']);
    expect(items[0].disconnectsAt).toEqual(
      new Date(NOW.getTime() + 25 * DAY_MS),
    );
  });

  it('counts brands with a working connection', async () => {
    await expect(
      setup().service.countBrandsWithLiveConnection(NOW),
    ).resolves.toBe(2);
  });
});

describe('AiConnectionService revoke', () => {
  it('revokes an own connection and drops its cache', async () => {
    const { db, cache, service } = setup();
    await service.revokeInBrand('brand-1', 'own', 'user-1', NOW);
    expect(db.connections.find((row) => row.id === 'own')!.revokedAt).toEqual(
      NOW,
    );
    expect(cache.invalidate).toHaveBeenCalledWith(
      CacheDependency.aiConnection('own'),
    );
  });

  it('answers 404 to a colleague connection when only own ones may be revoked', async () => {
    const { db, service } = setup();
    await expect(
      service.revokeInBrand('brand-1', 'colleague', 'user-1', NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      db.connections.find((row) => row.id === 'colleague')!.revokedAt,
    ).toBeNull();
  });

  it('lets a manager revoke any connection of the brand, never of another brand', async () => {
    const { service } = setup();
    await service.revokeInBrand('brand-1', 'colleague', null, NOW);
    await expect(
      service.revokeInBrand('brand-1', 'other-brand', null, NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.revokeInBrand('brand-1', 'platform', null, NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('answers 404 to a connection revoked already', async () => {
    const { service } = setup();
    await expect(
      service.revokeInBrand('brand-1', 'revoked', null, NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.revokeAny('revoked', NOW)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lets the platform admin page revoke any working connection', async () => {
    const { db, service } = setup();
    await service.revokeAny('other-brand', NOW);
    await service.revokeAny('platform', NOW);
    expect(
      db.connections
        .filter((row) => row.revokedAt === NOW)
        .map((row) => row.id),
    ).toEqual(['other-brand', 'platform']);
  });
});
