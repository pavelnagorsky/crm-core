import { OAuthClientKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { createFakeOAuthDb } from '../testing/fake-oauth-db.js';
import {
  CABINET_URL,
  CHALLENGE,
  MCP_URL,
  testUrls,
} from '../testing/oauth-test-setup.js';
import { OAuthAuthorizeService } from './oauth-authorize.service.js';
import { OAuthClientService } from './oauth-client.service.js';

const CIMD = {
  id: 'https://chatgpt.com/client.json',
  name: 'ChatGPT',
  kind: OAuthClientKind.CIMD,
  redirectUris: ['https://chatgpt.com/cb'],
};
const DCR = {
  id: 'b6f1d1a8-3a4e-4a49-9a51-7d1f0d6b8c11',
  name: 'Cursor',
  kind: OAuthClientKind.DCR,
  redirectUris: ['https://cursor.com/cb'],
};
const CONSENT_ERROR = `${CABINET_URL}/oauth/consent#error=invalid_request`;

function setup(client: typeof CIMD | typeof DCR | null) {
  const db = createFakeOAuthDb();
  const clients = { resolve: vi.fn(async () => client) };
  const service = new OAuthAuthorizeService(
    db as unknown as DatabaseService,
    clients as unknown as OAuthClientService,
    testUrls(),
  );
  const query = (extra: Record<string, unknown> = {}) => ({
    client_id: client?.id ?? 'x',
    redirect_uri: client?.redirectUris[0],
    response_type: 'code',
    state: 'st',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    resource: MCP_URL,
    ...extra,
  });
  return { db, service, query };
}

describe('OAuthAuthorizeService', () => {
  it('starts the request and sends the browser to the consent screen with its id in the fragment', async () => {
    const { db, service, query } = setup(CIMD);
    const location = await service.authorize(
      query({ resource: 'https://MCP.klendo.test/' }),
    );
    expect(db.requests).toHaveLength(1);
    expect(location).toBe(
      `${CABINET_URL}/oauth/consent#request=${db.requests[0].id}`,
    );
    expect(db.requests[0]).toMatchObject({
      clientName: 'ChatGPT',
      clientKind: 'CIMD',
      resource: MCP_URL,
      state: 'st',
    });
  });

  it('sends an unknown program or a foreign redirect address to the consent error screen', async () => {
    expect(
      await setup(null).service.authorize({
        client_id: 'x',
        redirect_uri: 'https://a.example/cb',
      }),
    ).toBe(CONSENT_ERROR);
    const { service, query } = setup(CIMD);
    expect(
      await service.authorize(
        query({ redirect_uri: 'https://chatgpt.com/cb/' }),
      ),
    ).toBe(CONSENT_ERROR);
    expect(
      await service.authorize(
        query({ redirect_uri: ['https://chatgpt.com/cb'] }),
      ),
    ).toBe(CONSENT_ERROR);
  });

  it.each([
    [{ code_challenge: undefined }, 'invalid_request'],
    [{ code_challenge_method: 'plain' }, 'invalid_request'],
    [{ response_type: 'token' }, 'unsupported_response_type'],
    [{ resource: 'https://api.klendo.test' }, 'invalid_target'],
  ])(
    'returns other errors to a CIMD program with state and iss: %o',
    async (extra, error) => {
      const { db, service, query } = setup(CIMD);
      const url = new URL(await service.authorize(query(extra)));
      expect(url.origin + url.pathname).toBe('https://chatgpt.com/cb');
      expect(url.searchParams.get('error')).toBe(error);
      expect(url.searchParams.get('state')).toBe('st');
      expect(url.searchParams.get('iss')).toBe(MCP_URL);
      expect(db.requests).toHaveLength(0);
    },
  );

  it('never redirects a DCR program with an error: our screen instead', async () => {
    const { service, query } = setup(DCR);
    expect(await service.authorize(query({ code_challenge: undefined }))).toBe(
      CONSENT_ERROR,
    );
    expect(
      await service.authorize(query({ resource: 'https://evil.example' })),
    ).toBe(CONSENT_ERROR);
  });

  it('takes a request without resource as one for this server', async () => {
    const { db, service, query } = setup(DCR);
    await service.authorize(query({ resource: undefined }));
    expect(db.requests[0].resource).toBe(MCP_URL);
  });
});
