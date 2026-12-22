import { JwtService } from '@nestjs/jwt';
import {
  AiAccessLevel,
  AiConnectionKind,
  OAuthClientKind,
  UserRole,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AccessService } from '../../access/services/access.service.js';
import { UserService } from '../../user/services/user.service.js';
import { createFakeOAuthDb } from '../testing/fake-oauth-db.js';
import {
  CHALLENGE,
  MCP_SECRET,
  MCP_URL,
  testConfig,
  testUrls,
  VERIFIER,
} from '../testing/oauth-test-setup.js';
import { sha256Hex } from '../utils/secrets.js';
import { AiConnectionMailService } from './ai-connection-mail.service.js';
import { AiConnectionService } from './ai-connection.service.js';
import { McpAccessTokens } from './mcp-access-tokens.service.js';
import { OAuthCodeExchangeService } from './oauth-code-exchange.service.js';
import { OAuthRefreshRotationService } from './oauth-refresh-rotation.service.js';
import { OAuthTokenService } from './oauth-token.service.js';

const CLIENT_ID = 'https://chatgpt.com/client.json';
const REDIRECT = 'https://chatgpt.com/cb';
const NOW = new Date('2026-12-22T10:00:00.000Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

function setup(role: UserRole = UserRole.USER) {
  const db = createFakeOAuthDb();
  const jwt = new JwtService();
  const access = {
    userAccess: vi.fn(async () => ({
      role,
      sessionsRevokedAt: null,
      brandMemberships: [],
      locationMemberships: [],
      permissions: {},
    })),
  };
  const users = {
    findById: vi.fn(async () => ({ email: 'admin@klendo.test' })),
  };
  const connections = {
    revoke: vi.fn(async (id: string, now = NOW) => {
      await db.aiConnection.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: now },
      });
    }),
    dropCache: vi.fn(async () => undefined),
  };
  const mail = { platformConnected: vi.fn(async () => undefined) };
  const urls = testUrls();
  const accessTokens = new McpAccessTokens(jwt, urls, testConfig());
  const service = new OAuthTokenService(
    new OAuthCodeExchangeService(
      db as unknown as DatabaseService,
      accessTokens,
      access as unknown as AccessService,
      users as unknown as UserService,
      connections as unknown as AiConnectionService,
      mail as unknown as AiConnectionMailService,
    ),
    new OAuthRefreshRotationService(
      db as unknown as DatabaseService,
      accessTokens,
      urls,
      access as unknown as AccessService,
      connections as unknown as AiConnectionService,
    ),
  );
  const approve = (kind: AiConnectionKind = AiConnectionKind.BRAND) => {
    const code = `code-${db.requests.length}`;
    db.requests.push({
      id: `request-${db.requests.length}`,
      clientId: CLIENT_ID,
      clientName: 'ChatGPT',
      clientKind: OAuthClientKind.CIMD,
      redirectUri: REDIRECT,
      state: 'st',
      codeChallenge: CHALLENGE,
      resource: MCP_URL,
      userId: 'user-1',
      choice:
        kind === AiConnectionKind.BRAND
          ? {
              kind,
              brandId: 'brand-1',
              locationIds: ['loc-1'],
              level: AiAccessLevel.READ,
            }
          : {
              kind,
              brandId: null,
              locationIds: [],
              level: AiAccessLevel.WRITE,
            },
      codeHash: sha256Hex(code),
      consumedAt: null,
      connectionId: null,
      expiresAt: later(60_000),
      createdAt: NOW,
    });
    return code;
  };
  const exchange = (
    code: string,
    extra: Record<string, unknown> = {},
    at = NOW,
  ) =>
    service.exchange(
      {
        grant_type: 'authorization_code',
        code,
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT,
        code_verifier: VERIFIER,
        resource: `${MCP_URL}/`,
        ...extra,
      },
      at,
    );
  const refresh = (
    token: string,
    at: Date,
    extra: Record<string, unknown> = {},
  ) =>
    service.exchange(
      {
        grant_type: 'refresh_token',
        refresh_token: token,
        client_id: CLIENT_ID,
        ...extra,
      },
      at,
    );
  return { db, jwt, service, connections, mail, approve, exchange, refresh };
}

const grantError = (code: string) =>
  expect.objectContaining({
    response: expect.objectContaining({ error: code }),
  });

describe('OAuthTokenService: authorization code', () => {
  it('makes the connection on exchange and answers tokens for this server', async () => {
    const { db, jwt, approve, exchange } = setup();
    const tokens = await exchange(approve());
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });
    expect(db.connections).toHaveLength(1);
    expect(db.connections[0]).toMatchObject({
      kind: 'BRAND',
      brandId: 'brand-1',
      level: 'READ',
      redirectHost: 'chatgpt.com',
      expiresAt: null,
    });
    expect(db.links).toEqual([
      { connectionId: db.connections[0].id, locationId: 'loc-1' },
    ]);
    const payload = await jwt.verifyAsync(tokens.access_token, {
      secret: MCP_SECRET,
      audience: MCP_URL,
      issuer: MCP_URL,
      clockTimestamp: Math.floor(NOW.getTime() / 1000),
    });
    expect(payload).toMatchObject({ sub: 'user-1', cid: db.connections[0].id });
    expect(db.connections[0].refreshTokenHash).toBe(
      sha256Hex(tokens.refresh_token),
    );
  });

  it('replaces the previous connection of the same program, person and brand', async () => {
    const { db, approve, exchange, connections } = setup();
    await exchange(approve());
    await exchange(approve());
    expect(db.connections.map((row) => row.revokedAt)).toEqual([NOW, null]);
    expect(connections.dropCache).toHaveBeenLastCalledWith([
      db.connections[0].id,
    ]);
  });

  it('refuses a replayed code and revokes the connection made by it', async () => {
    const { db, approve, exchange } = setup();
    const code = approve();
    await exchange(code);
    await expect(exchange(code)).rejects.toEqual(grantError('invalid_grant'));
    expect(db.connections[0].revokedAt).toEqual(NOW);
  });

  it('refuses an expired code', async () => {
    const { db, approve, exchange } = setup();
    await expect(exchange(approve(), {}, later(61_000))).rejects.toEqual(
      grantError('invalid_grant'),
    );
    expect(db.connections).toHaveLength(0);
  });

  it.each([
    [{ code_verifier: `${VERIFIER.slice(0, -1)}A` }, 'invalid_grant'],
    [{ client_id: 'https://evil.example/client.json' }, 'invalid_grant'],
    [{ redirect_uri: 'https://chatgpt.com/other' }, 'invalid_grant'],
    [{ resource: 'https://api.klendo.test' }, 'invalid_target'],
  ])('refuses a code with %o', async (extra, error) => {
    const { db, approve, exchange } = setup();
    await expect(exchange(approve(), extra)).rejects.toEqual(grantError(error));
    expect(db.connections).toHaveLength(0);
    expect(db.requests[0].consumedAt).toBeNull();
  });

  it('gives a platform admin a 15-minute token, a 90-day life and an email', async () => {
    const { db, approve, exchange, mail } = setup(UserRole.ADMIN);
    const tokens = await exchange(approve(AiConnectionKind.PLATFORM));
    expect(tokens.expires_in).toBe(900);
    expect(db.connections[0]).toMatchObject({
      kind: 'PLATFORM',
      level: 'WRITE',
      brandId: null,
    });
    expect(db.connections[0].expiresAt).toEqual(later(90 * 86_400_000));
    expect(mail.platformConnected).toHaveBeenCalledWith(
      'admin@klendo.test',
      'ChatGPT',
      NOW,
      expect.anything(),
    );
  });

  it('refuses a platform connection when the person is no longer an admin', async () => {
    const { db, approve, exchange } = setup(UserRole.USER);
    await expect(exchange(approve(AiConnectionKind.PLATFORM))).rejects.toEqual(
      grantError('invalid_grant'),
    );
    expect(db.connections).toHaveLength(0);
  });

  it('refuses another grant type', async () => {
    const { service } = setup();
    await expect(service.exchange({ grant_type: 'password' })).rejects.toEqual(
      grantError('unsupported_grant_type'),
    );
  });
});

describe('OAuthTokenService: refresh token', () => {
  it('replaces the refresh token on every exchange and slides its life', async () => {
    const { db, approve, exchange, refresh } = setup();
    const first = await exchange(approve());
    const second = await refresh(first.refresh_token, later(1000));
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(db.connections[0]).toMatchObject({
      refreshTokenHash: sha256Hex(second.refresh_token),
      previousRefreshTokenHash: sha256Hex(first.refresh_token),
      rotatedAt: later(1000),
      refreshExpiresAt: later(1000 + 30 * 86_400_000),
    });
  });

  it('answers a retry of the previous token within 60 seconds without revoking', async () => {
    const { db, approve, exchange, refresh } = setup();
    const first = await exchange(approve());
    const second = await refresh(first.refresh_token, later(1000));
    await expect(refresh(first.refresh_token, later(30_000))).rejects.toEqual(
      grantError('invalid_grant'),
    );
    expect(db.connections[0].revokedAt).toBeNull();
    await expect(
      refresh(second.refresh_token, later(31_000)),
    ).resolves.toBeDefined();
  });

  it('revokes the connection when a replaced token comes later', async () => {
    const { db, approve, exchange, refresh } = setup();
    const first = await exchange(approve());
    const second = await refresh(first.refresh_token, later(1000));
    await expect(refresh(first.refresh_token, later(62_000))).rejects.toEqual(
      grantError('invalid_grant'),
    );
    expect(db.connections[0].revokedAt).toEqual(later(62_000));
    await expect(refresh(second.refresh_token, later(63_000))).rejects.toEqual(
      grantError('invalid_grant'),
    );
  });

  it('lets only one of two parallel exchanges of the same token win, without revoking', async () => {
    const { db, approve, exchange, refresh } = setup();
    const first = await exchange(approve());
    const results = await Promise.allSettled([
      refresh(first.refresh_token, later(1000)),
      refresh(first.refresh_token, later(1000)),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(db.connections[0].revokedAt).toBeNull();
  });

  it('refuses a token sent by another program', async () => {
    const { db, approve, exchange, refresh } = setup();
    const first = await exchange(approve());
    await expect(
      refresh(first.refresh_token, later(1000), {
        client_id: 'https://evil.example/c.json',
      }),
    ).rejects.toEqual(grantError('invalid_grant'));
    expect(db.connections[0].revokedAt).toBeNull();
  });

  it('never lets a platform refresh token outlive the 90-day limit', async () => {
    const { db, approve, exchange, refresh } = setup(UserRole.ADMIN);
    const first = await exchange(approve(AiConnectionKind.PLATFORM));
    const day = (n: number) => later(n * 86_400_000);
    const second = await refresh(first.refresh_token, day(29));
    const third = await refresh(second.refresh_token, day(58));
    await refresh(third.refresh_token, day(80));
    expect(db.connections[0].refreshExpiresAt).toEqual(day(90));
  });

  it('refuses refresh after the end of life of a platform connection', async () => {
    const { approve, exchange, refresh } = setup(UserRole.ADMIN);
    const first = await exchange(approve(AiConnectionKind.PLATFORM));
    await expect(
      refresh(first.refresh_token, later(90 * 86_400_000 + 1)),
    ).rejects.toEqual(grantError('invalid_grant'));
  });
});
