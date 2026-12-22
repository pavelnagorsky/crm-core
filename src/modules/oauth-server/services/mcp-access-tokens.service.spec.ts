import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AiConnection, AiConnectionKind } from '@prisma/client';
import {
  CABINET_SECRET,
  MCP_SECRET,
  MCP_URL,
  testConfig,
  testUrls,
} from '../testing/oauth-test-setup.js';
import { McpAccessTokens } from './mcp-access-tokens.service.js';

const NOW = new Date();
const connection = {
  id: 'connection-1',
  userId: 'user-1',
  kind: AiConnectionKind.BRAND,
} as AiConnection;

function setup() {
  const jwt = new JwtService();
  const tokens = new McpAccessTokens(jwt, testUrls(), testConfig());
  const sign = (secret: string, options: Record<string, unknown> = {}) =>
    jwt.signAsync(
      { sub: 'user-1', cid: 'connection-1' },
      { secret, audience: MCP_URL, issuer: MCP_URL, expiresIn: 60, ...options },
    );
  return { jwt, tokens, sign };
}

describe('McpAccessTokens', () => {
  it('verifies the token it issued', async () => {
    const { tokens } = setup();
    const answer = await tokens.issue(connection, 'refresh-1', NOW);
    expect(answer).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: 'refresh-1',
    });
    await expect(tokens.verify(answer.access_token)).resolves.toMatchObject({
      sub: 'user-1',
      cid: 'connection-1',
    });
  });

  it('refuses a cabinet token, another audience or issuer, an expired token and garbage', async () => {
    const { jwt, tokens, sign } = setup();
    const cabinet = await jwt.signAsync(
      { sub: 'user-1', role: 'USER' },
      { secret: CABINET_SECRET, expiresIn: 60 },
    );
    for (const token of [
      cabinet,
      await sign(CABINET_SECRET),
      await sign(MCP_SECRET, { audience: 'https://api.klendo.test' }),
      await sign(MCP_SECRET, { issuer: 'https://evil.example' }),
      await sign(MCP_SECRET, { expiresIn: -10 }),
      'not-a-jwt',
    ])
      await expect(tokens.verify(token)).resolves.toBeNull();
  });

  it('refuses a token without the connection id', async () => {
    const { jwt, tokens } = setup();
    const token = await jwt.signAsync(
      { sub: 'user-1' },
      { secret: MCP_SECRET, audience: MCP_URL, issuer: MCP_URL, expiresIn: 60 },
    );
    await expect(tokens.verify(token)).resolves.toBeNull();
  });

  it('does not start with the secret of cabinet tokens', () => {
    const config = new ConfigService({
      mcp: { publicUrl: MCP_URL, accessTokenSecret: 'same' },
      jwt: { accessTokenSecret: 'same' },
    });
    expect(
      () => new McpAccessTokens(new JwtService(), testUrls(), config),
    ).toThrow('must differ from ACCESS_TOKEN_SECRET');
  });
});
