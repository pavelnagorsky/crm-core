import { JwtService } from '@nestjs/jwt';
import {
  AiAccessLevel,
  AiConnection,
  AiConnectionKind,
  BusinessRole,
  UserRole,
} from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { createTestCache } from '../../../shared/cache/testing/create-test-cache.js';
import { AccessService } from '../../access/services/access.service.js';
import { authorizeTestToken } from '../../auth/testing/factories/token-payload.factory.js';
import { UserService } from '../../user/services/user.service.js';
import { createFakeOAuthDb } from '../testing/fake-oauth-db.js';
import {
  MCP_SECRET,
  MCP_URL,
  testConfig,
  testUrls,
} from '../testing/oauth-test-setup.js';
import { AiConnectionService } from './ai-connection.service.js';
import { McpAccessTokens } from './mcp-access-tokens.service.js';
import { OAuthConnectionsFacade } from './oauth-connections.facade.js';

// Real time: the issued tokens are checked against the clock.
const NOW = new Date(Math.floor(Date.now() / 1000) * 1000);
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

function setup() {
  const db = createFakeOAuthDb();
  db.connections.push({
    id: 'connection-1',
    userId: 'user-1',
    kind: AiConnectionKind.BRAND,
    brandId: 'brand-1',
    level: AiAccessLevel.READ,
    clientName: 'ChatGPT',
    createdAt: minutesAgo(60),
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
  });
  db.links.push({ connectionId: 'connection-1', locationId: 'loc-1' });
  const jwt = new JwtService();
  const urls = testUrls();
  const access = {
    userAccess: vi.fn(async () => ({
      role: UserRole.USER,
      sessionsRevokedAt: null,
      signedOutAt: null,
      brandMemberships: [],
      locationMemberships: [],
      permissions: {},
    })),
  };
  const users = {
    findAccessParticipants: vi.fn(async () => [
      { id: 'user-1', firstName: 'Анна', lastName: null },
    ]),
  };
  const connections = { dropCache: vi.fn(async () => undefined) };
  const tokens = new McpAccessTokens(jwt, urls, testConfig());
  const facade = new OAuthConnectionsFacade(
    testDb(db),
    createTestCache(false),
    access as unknown as AccessService,
    users as unknown as UserService,
    connections as unknown as AiConnectionService,
    tokens,
    urls,
  );
  const issue = async (userId = 'user-1') =>
    (
      await tokens.issue(
        {
          id: 'connection-1',
          userId,
          kind: AiConnectionKind.BRAND,
        } as AiConnection,
        'refresh',
        NOW,
      )
    ).access_token;
  return { db, jwt, facade, connections, issue };
}

describe('OAuthConnectionsFacade.verifyAccessToken', () => {
  it('answers the working connection of a valid token', async () => {
    const { facade, issue } = setup();
    await expect(
      facade.verifyAccessToken(await issue(), NOW),
    ).resolves.toMatchObject({
      id: 'connection-1',
      userFirstName: 'Анна',
      locationIds: ['loc-1'],
    });
  });

  it('refuses a token of another person for the connection', async () => {
    const { facade, issue } = setup();
    await expect(
      facade.verifyAccessToken(await issue('user-2'), NOW),
    ).resolves.toBeNull();
  });

  it('refuses a token of a revoked connection', async () => {
    const { db, facade, issue } = setup();
    db.connections[0].revokedAt = minutesAgo(1);
    await expect(
      facade.verifyAccessToken(await issue(), NOW),
    ).resolves.toBeNull();
  });

  it('refuses a token signed with another secret', async () => {
    const { jwt, facade } = setup();
    const token = await jwt.signAsync(
      { sub: 'user-1', cid: 'connection-1' },
      {
        secret: `${MCP_SECRET}-other`,
        audience: MCP_URL,
        issuer: MCP_URL,
        expiresIn: 60,
      },
    );
    await expect(facade.verifyAccessToken(token, NOW)).resolves.toBeNull();
  });

  it('names the resource metadata address', () => {
    expect(setup().facade.resourceMetadataUrl).toBe(
      `${MCP_URL}/.well-known/oauth-protected-resource`,
    );
  });
});

describe('OAuthConnectionsFacade.touch', () => {
  const active = async (facade: OAuthConnectionsFacade) =>
    (await facade.resolveActive('connection-1', NOW))!;

  it('writes the first request and drops the cached connection', async () => {
    const { db, facade, connections } = setup();
    await facade.touch(await active(facade), NOW);
    expect(db.connections[0].lastUsedAt).toEqual(NOW);
    expect(connections.dropCache).toHaveBeenCalledWith(['connection-1']);
  });

  it('writes nothing within 10 minutes of the last write', async () => {
    const { db, facade, connections } = setup();
    db.connections[0].lastUsedAt = minutesAgo(9);
    await facade.touch(await active(facade), NOW);
    expect(db.aiConnection.updateMany).not.toHaveBeenCalled();
    expect(db.connections[0].lastUsedAt).toEqual(minutesAgo(9));
    expect(connections.dropCache).not.toHaveBeenCalled();
  });

  it('writes again after 10 minutes', async () => {
    const { db, facade } = setup();
    db.connections[0].lastUsedAt = minutesAgo(10);
    await facade.touch(await active(facade), NOW);
    expect(db.connections[0].lastUsedAt).toEqual(NOW);
  });

  it('keeps a fresher write of a parallel call made after the connection was read', async () => {
    const { db, facade, connections } = setup();
    const stale = await active(facade);
    db.connections[0].lastUsedAt = minutesAgo(1);
    await facade.touch(stale, NOW);
    expect(db.connections[0].lastUsedAt).toEqual(minutesAgo(1));
    expect(connections.dropCache).not.toHaveBeenCalled();
  });
});

describe('OAuthConnectionsFacade.actingUser', () => {
  const live = authorizeTestToken({
    sub: 'user-1',
    role: UserRole.ADMIN,
    brandMemberships: [{ brandId: 'brand-1', role: BusinessRole.OWNER }],
    locationMemberships: [
      {
        locationId: 'loc-1',
        brandId: 'brand-1',
        role: BusinessRole.OWNER,
        inherited: true,
      },
      {
        locationId: 'loc-2',
        brandId: 'brand-1',
        role: BusinessRole.OWNER,
        inherited: true,
      },
    ],
  });

  it('cuts a brand connection to its locations, without the platform role', async () => {
    const { facade } = setup();
    const connection = (await facade.resolveActive('connection-1', NOW))!;
    const user = facade.actingUser(connection, live);
    expect(user.role).toBe(UserRole.USER);
    expect(user.locationMemberships.map((row) => row.locationId)).toEqual([
      'loc-1',
    ]);
  });

  it('keeps the live access of a platform connection', async () => {
    const { facade } = setup();
    const connection = (await facade.resolveActive('connection-1', NOW))!;
    expect(
      facade.actingUser(
        { ...connection, kind: AiConnectionKind.PLATFORM, brandId: null },
        live,
      ),
    ).toBe(live);
  });
});
