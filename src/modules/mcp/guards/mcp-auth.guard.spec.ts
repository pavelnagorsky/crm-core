import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AiAccessLevel, AiConnectionKind } from '@prisma/client';
import { ActiveConnection } from '../../oauth-server/interfaces/active-connection.interface.js';
import { OAuthConnectionsFacade } from '../../oauth-server/services/oauth-connections.facade.js';
import { McpRequest } from '../interfaces/mcp-request.interface.js';
import { McpContextService } from '../services/mcp-context.service.js';
import { McpAuthGuard } from './mcp-auth.guard.js';

const METADATA_URL =
  'https://mcp.klendo.test/.well-known/oauth-protected-resource';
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

function setup(
  resolved: ActiveConnection | null = connection,
  built: unknown = { tool: { connectionId: 'connection-1' }, blocked: false },
) {
  const facade = {
    resourceMetadataUrl: METADATA_URL,
    verifyAccessToken: vi.fn(async () => resolved),
    touch: vi.fn(async () => undefined),
  };
  const contexts = { build: vi.fn(async () => built) };
  const guard = new McpAuthGuard(
    facade as unknown as OAuthConnectionsFacade,
    contexts as unknown as McpContextService,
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
  return { run, facade, contexts, built };
}

describe('McpAuthGuard', () => {
  it('puts the acting context on the request for a working connection', async () => {
    const { run, facade, built } = setup();
    const { request, error } = await run('Bearer token-1');
    expect(error).toBeNull();
    expect(facade.verifyAccessToken).toHaveBeenCalledWith(
      'token-1',
      expect.any(Date),
    );
    expect(request.mcp).toBe(built);
    expect(facade.touch).toHaveBeenCalledWith(connection, expect.any(Date));
  });

  it('answers 401 with the resource metadata address when the token is not accepted', async () => {
    const { run, facade } = setup(null);
    const { error, headers } = await run('Bearer token-1');
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(headers['WWW-Authenticate']).toBe(
      `Bearer resource_metadata="${METADATA_URL}"`,
    );
    expect(facade.touch).not.toHaveBeenCalled();
  });

  it.each([
    ['no header', undefined],
    ['another scheme', 'Basic abc'],
    ['no token', 'Bearer'],
  ])('answers 401 to %s without checking a token', async (_name, header) => {
    const { run, facade } = setup();
    expect((await run(header)).error).toBeInstanceOf(UnauthorizedException);
    expect(facade.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('answers 401 when the person no longer exists', async () => {
    const { run, facade } = setup(connection, null);
    expect((await run('Bearer token-1')).error).toBeInstanceOf(
      UnauthorizedException,
    );
    expect(facade.touch).not.toHaveBeenCalled();
  });
});
