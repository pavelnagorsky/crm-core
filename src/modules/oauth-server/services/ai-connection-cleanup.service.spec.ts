import { AiConnectionKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { aiConnectionRow } from '../testing/ai-connection-row.js';
import { createFakeOAuthDb } from '../testing/fake-oauth-db.js';
import { AiConnectionCleanupService } from './ai-connection-cleanup.service.js';
import { AiConnectionService } from './ai-connection.service.js';

const NOW = new Date('2026-12-22T03:40:00.000Z');
const DAY_MS = 24 * 60 * 60_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

function setup() {
  const db = createFakeOAuthDb();
  const connections = { dropCache: vi.fn(async () => undefined) };
  const service = new AiConnectionCleanupService(
    db as unknown as DatabaseService,
    connections as unknown as AiConnectionService,
  );
  const revokedIds = () =>
    db.connections
      .filter((row) => row.revokedAt?.toString() === NOW.toString())
      .map((row) => row.id);
  return { db, connections, service, revokedIds };
}

describe('AiConnectionCleanupService', () => {
  it('revokes brand connections idle for 90 days and platform ones idle for 30 days', async () => {
    const { db, connections, service, revokedIds } = setup();
    db.connections.push(
      aiConnectionRow({ id: 'brand-idle', lastUsedAt: daysAgo(91) }),
      aiConnectionRow({ id: 'brand-recent', lastUsedAt: daysAgo(89) }),
      aiConnectionRow({ id: 'brand-unused', createdAt: daysAgo(91) }),
      aiConnectionRow({
        id: 'platform-idle',
        kind: AiConnectionKind.PLATFORM,
        brandId: null,
        lastUsedAt: daysAgo(31),
      }),
      aiConnectionRow({
        id: 'platform-recent',
        kind: AiConnectionKind.PLATFORM,
        brandId: null,
        createdAt: daysAgo(31),
        lastUsedAt: daysAgo(29),
      }),
      aiConnectionRow({
        id: 'platform-ended',
        kind: AiConnectionKind.PLATFORM,
        brandId: null,
        lastUsedAt: daysAgo(1),
        expiresAt: NOW,
      }),
    );
    await service.cleanup(NOW);
    expect(revokedIds()).toEqual([
      'brand-idle',
      'brand-unused',
      'platform-idle',
      'platform-ended',
    ]);
    expect(connections.dropCache).toHaveBeenCalledWith([
      'brand-idle',
      'brand-unused',
      'platform-idle',
      'platform-ended',
    ]);
  });

  it('deletes revoked connections after 90 days and stale requests', async () => {
    const { db, service } = setup();
    db.connections.push(
      aiConnectionRow({ id: 'old', revokedAt: daysAgo(91) }),
      aiConnectionRow({ id: 'fresh', revokedAt: daysAgo(89) }),
    );
    db.requests.push(
      { id: 'stale', expiresAt: new Date(NOW.getTime() - 11 * 60_000) },
      { id: 'waiting', expiresAt: new Date(NOW.getTime() + 5 * 60_000) },
    );
    await service.cleanup(NOW);
    expect(db.connections.map((row) => row.id)).toEqual(['fresh']);
    expect(db.requests.map((row) => row.id)).toEqual(['waiting']);
  });

  it('forgets registered programs without connections after 30 days', async () => {
    const { db, connections, service } = setup();
    db.clients.push(
      { id: 'unused-old', createdAt: daysAgo(31) },
      { id: 'used-old', createdAt: daysAgo(31) },
      { id: 'unused-new', createdAt: daysAgo(29) },
    );
    db.connections.push(
      aiConnectionRow({ clientId: 'used-old', lastUsedAt: daysAgo(1) }),
    );
    await service.cleanup(NOW);
    expect(db.clients.map((row) => row.id)).toEqual(['used-old', 'unused-new']);
    expect(connections.dropCache).not.toHaveBeenCalled();
  });
});
