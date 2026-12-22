import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AiAccessLevel, AiConnectionKind } from '@prisma/client';
import { ActiveConnection } from '../../oauth-server/interfaces/active-connection.interface.js';
import { OAuthConnectionsFacade } from '../../oauth-server/services/oauth-connections.facade.js';
import { McpRequest } from '../interfaces/mcp-request.interface.js';
import { McpContextService } from '../services/mcp-context.service.js';
import { McpAuthGuard } from './mcp-auth.guard.js';

const MCP_URL = 'https://mcp.klendo.test';
const SECRET = 'test-mcp-access-secret';
const connection: ActiveConnection = {
  id: 'connection-1',
  userId: 'user-1',
  userFirstName: 'Анна',
  userLastName: null,
  kind: AiConnectionKind.BRAND,
  brandId: 'brand-1',
  level: AiAccessLevel.READ,
  clientName: 'ChatGPT',
  locationIds: ['loc-1'],
  createdAt: new Date(),
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
};

function setup(resolved: ActiveConnection | null = connection) {
  const jwt = new JwtService();
  const facade = {
    resolveActive: vi.fn(async () => resolved),
    touch: vi.fn(async () => undefined),
  };
  const mcp = { tool: { connectionId: 'connection-1' }, blocked: false };
  const contexts = { build: vi.fn(async () => mcp) };
  const guard = new McpAuthGuard(
    jwt,
    facade as unknown as OAuthConnectionsFacade,
    contexts as unknown as McpContextService,
    new ConfigService({
      mcp: { publicUrl: `${MCP_URL}/`, accessTokenSecret: SECRET },
    }),
  );
  const run = async (authorization?: string) => {
    const request = { headers: { authorization } } as McpRequest;
    const headers: Record<string, string> = {};
    const response = {
      setHeader: (name: string, value: string) => (headers[name] = value),
    };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;
    try {
      await guard.canActivate(context);
      return { request, headers, error: null };
    } catch (error) {
      return { request, headers, error };
    }
  };
  const sign = (secret: string, options: Record<string, unknown> = {}) =>
    jwt.signAsync(
      { sub: 'user-1', cid: 'connection-1' },
      { secret, audience: MCP_URL, issuer: MCP_URL, expiresIn: 60, ...options },
    );
  /** A cabinet access token: the cabinet secret, no audience or issuer. */
  const cabinet = () =>
    jwt.signAsync(
      { sub: 'user-1', role: 'USER' },
      { secret: 'cabinet-access-secret', expiresIn: 60 },
    );
  return { run, sign, cabinet, facade, contexts, mcp };
}

describe('McpAuthGuard', () => {
  it('puts the acting context on the request for a valid MCP token', async () => {
    const { run, sign, facade, mcp } = setup();
    const { request, error } = await run(`Bearer ${await sign(SECRET)}`);
    expect(error).toBeNull();
    expect(request.mcp).toBe(mcp);
    expect(facade.touch).toHaveBeenCalledWith(connection, expect.any(Date));
  });

  it('answers 401 with the resource metadata address to a cabinet token', async () => {
    const { run, cabinet } = setup();
    const { error, headers } = await run(`Bearer ${await cabinet()}`);
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(headers['WWW-Authenticate']).toBe(
      `Bearer resource_metadata="${MCP_URL}/.well-known/oauth-protected-resource"`,
    );
  });

  it.each([
    ['no header', undefined],
    ['another scheme', 'Basic abc'],
    ['garbage', 'Bearer not-a-jwt'],
  ])('answers 401 to %s', async (_name, header) => {
    const { error } = await setup().run(header);
    expect(error).toBeInstanceOf(UnauthorizedException);
  });

  it('answers 401 to a token of another audience or a revoked connection', async () => {
    const other = setup();
    expect(
      (
        await other.run(
          `Bearer ${await other.sign(SECRET, { audience: 'https://api.klendo.test' })}`,
        )
      ).error,
    ).toBeInstanceOf(UnauthorizedException);
    const revoked = setup(null);
    expect(
      (await revoked.run(`Bearer ${await revoked.sign(SECRET)}`)).error,
    ).toBeInstanceOf(UnauthorizedException);
  });
});
