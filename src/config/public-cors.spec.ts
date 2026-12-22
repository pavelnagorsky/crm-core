import { corsConfig } from './cors.config.js';
import { corsFor, isMcpPath, isPublicApiPath } from './public-cors.js';

describe('public api cors', () => {
  it('allows any origin on guest routes and keeps the allowlist everywhere else', () => {
    expect(
      isPublicApiPath(
        '/public/businesses/6d9f5c3e-1c2b-4f0a-9a1b-2c3d4e5f6071/booking-setup',
      ),
    ).toBe(true);
    expect(
      isPublicApiPath(
        '/public/booking-widgets/6d9f5c3e-1c2b-4f0a-9a1b-2c3d4e5f6071',
      ),
    ).toBe(true);
    expect(isPublicApiPath('/public/bookings')).toBe(true);
    expect(isPublicApiPath('/public/bookings/me')).toBe(true);
    expect(
      isPublicApiPath(
        '/businesses/6d9f5c3e-1c2b-4f0a-9a1b-2c3d4e5f6071/public',
      ),
    ).toBe(true);
    expect(
      isPublicApiPath(
        '/businesses/6d9f5c3e-1c2b-4f0a-9a1b-2c3d4e5f6071/calendar/public/available-slots',
      ),
    ).toBe(true);
    expect(
      isPublicApiPath(
        '/businesses/6d9f5c3e-1c2b-4f0a-9a1b-2c3d4e5f6071/booking-pages',
      ),
    ).toBe(false);

    const open = corsFor('/public/bookings');
    expect(open.origin).toBe(true);
    expect(open.credentials).toBe(true);
    expect(corsFor('/auth/refresh')).toBe(corsConfig);
  });

  it('answers any origin without credentials on the MCP host routes', () => {
    expect(isMcpPath('/mcp')).toBe(true);
    expect(isMcpPath('/MCP/oauth/token')).toBe(true);
    expect(isMcpPath('/mcp/.well-known/oauth-protected-resource')).toBe(true);
    expect(isMcpPath('/.well-known/oauth-authorization-server/mcp')).toBe(true);
    expect(isMcpPath('/mcpx')).toBe(false);
    expect(isMcpPath('/oauth/requests/1')).toBe(false);

    const mcp = corsFor('/mcp');
    expect(mcp.origin).toBe(true);
    expect(mcp.credentials).toBe(false);
    expect(mcp.allowedHeaders).toEqual(
      expect.arrayContaining([
        'Authorization',
        'Content-Type',
        'MCP-Protocol-Version',
        'Mcp-Method',
        'Mcp-Name',
      ]),
    );
  });
});
