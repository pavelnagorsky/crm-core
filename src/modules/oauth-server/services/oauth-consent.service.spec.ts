import { AiAccessLevel, AiConnectionKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { createFakeOAuthDb } from '../testing/fake-oauth-db.js';
import { MCP_URL, testUrls } from '../testing/oauth-test-setup.js';
import { sha256Hex } from '../utils/secrets.js';
import { OAuthConsentService } from './oauth-consent.service.js';

const NOW = new Date('2026-12-22T10:00:00.000Z');
const choice = {
  kind: AiConnectionKind.BRAND,
  brandId: 'brand-1',
  locationIds: ['loc-1'],
  level: AiAccessLevel.READ,
};

function setup() {
  const db = createFakeOAuthDb();
  db.requests.push({
    id: 'request-1',
    redirectUri: 'https://chatgpt.com/cb',
    state: 'st',
    userId: null,
    codeHash: null,
    consumedAt: null,
    expiresAt: new Date(NOW.getTime() + 600_000),
  });
  return {
    db,
    service: new OAuthConsentService(
      db as unknown as DatabaseService,
      testUrls(),
    ),
  };
}

describe('OAuthConsentService', () => {
  it('belongs to the first account that opens it; another account sees it as not finished', async () => {
    const { db, service } = setup();
    const own = await service.open('request-1', 'user-1', NOW);
    expect(own.request?.id).toBe('request-1');
    expect(own.denyUrl).toBe(
      `https://chatgpt.com/cb?error=access_denied&state=st&iss=${encodeURIComponent(MCP_URL)}`,
    );
    expect(db.requests[0].userId).toBe('user-1');
    expect(await service.open('request-1', 'user-2', NOW)).toEqual({
      request: null,
      denyUrl: null,
    });
    await expect(
      service.approve('request-1', 'user-2', choice, NOW),
    ).rejects.toMatchObject({ errorCode: 'AI_CONNECTION_REQUEST_EXPIRED' });
  });

  it('shows an expired request as not finished, with the way back to the program', async () => {
    const { service } = setup();
    const lookup = await service.open(
      'request-1',
      'user-1',
      new Date(NOW.getTime() + 601_000),
    );
    expect(lookup.request).toBeNull();
    expect(lookup.denyUrl).toContain('error=access_denied');
    expect(await service.open('unknown', 'user-1', NOW)).toEqual({
      request: null,
      denyUrl: null,
    });
  });

  it('issues a 60-second code once and answers the program address with it', async () => {
    const { db, service } = setup();
    await service.open('request-1', 'user-1', NOW);
    const url = new URL(
      await service.approve('request-1', 'user-1', choice, NOW),
    );
    const code = url.searchParams.get('code')!;
    expect(url.searchParams.get('state')).toBe('st');
    expect(url.searchParams.get('iss')).toBe(MCP_URL);
    expect(db.requests[0]).toMatchObject({
      codeHash: sha256Hex(code),
      choice,
      expiresAt: new Date(NOW.getTime() + 60_000),
    });
    await expect(
      service.approve('request-1', 'user-1', choice, NOW),
    ).rejects.toMatchObject({ errorCode: 'AI_CONNECTION_REQUEST_EXPIRED' });
  });

  it('«Отмена» deletes the request and answers access_denied', async () => {
    const { db, service } = setup();
    await service.open('request-1', 'user-1', NOW);
    expect(await service.deny('request-1', 'user-1')).toContain(
      'error=access_denied',
    );
    expect(db.requests).toHaveLength(0);
  });
});
