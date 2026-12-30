import { createHash } from 'node:crypto';
import { normalizeResource } from './normalize-resource.js';
import { verifyPkceS256 } from './pkce.js';
import {
  isAllowedRedirectUri,
  redirectHost,
  redirectWithParams,
} from './redirect-url.js';
import { isConnectionLive } from './is-connection-live.js';

const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const challenge = createHash('sha256').update(verifier).digest('base64url');

describe('PKCE S256', () => {
  it('accepts the verifier of the challenge and nothing else', () => {
    expect(verifyPkceS256(verifier, challenge)).toBe(true);
    expect(verifyPkceS256(`${verifier.slice(0, -1)}x`, challenge)).toBe(false);
    expect(verifyPkceS256('short', challenge)).toBe(false);
    expect(verifyPkceS256(undefined, challenge)).toBe(false);
    expect(verifyPkceS256(challenge, challenge)).toBe(false);
  });
});

describe('normalizeResource', () => {
  it('drops the trailing slash and the fragment, lowercases scheme and host', () => {
    expect(normalizeResource('https://MCP.Klendo.by/')).toBe(
      'https://mcp.klendo.by',
    );
    expect(normalizeResource('https://mcp.klendo.by')).toBe(
      'https://mcp.klendo.by',
    );
    expect(normalizeResource('HTTP://localhost:3000/mcp/')).toBe(
      'http://localhost:3000/mcp',
    );
    expect(normalizeResource('https://mcp.klendo.by/#x')).toBe(
      'https://mcp.klendo.by',
    );
    expect(normalizeResource('https://mcp.klendo.by/other')).toBe(
      'https://mcp.klendo.by/other',
    );
  });

  it('refuses what is not an absolute http(s) address', () => {
    for (const value of [
      '',
      'mcp.klendo.by',
      'ftp://mcp.klendo.by',
      'https://u:p@mcp.klendo.by',
      42,
      null,
    ])
      expect(normalizeResource(value)).toBeNull();
  });
});

describe('redirect addresses', () => {
  it('adds the answer to the program query and skips empty values', () => {
    expect(
      redirectWithParams('https://chatgpt.com/cb?x=1', {
        code: 'c',
        state: null,
        iss: 'https://mcp.klendo.by',
      }),
    ).toBe('https://chatgpt.com/cb?x=1&code=c&iss=https%3A%2F%2Fmcp.klendo.by');
  });

  it('shows the checked host, programs on the computer as localhost', () => {
    expect(redirectHost('https://ChatGPT.com/cb')).toBe('chatgpt.com');
    expect(redirectHost('http://127.0.0.1:33418/cb')).toBe('localhost');
    expect(redirectHost('http://localhost:6274/cb')).toBe('localhost');
  });

  it('lets a program register https or loopback http only', () => {
    expect(isAllowedRedirectUri('https://cursor.com/cb')).toBe(true);
    expect(isAllowedRedirectUri('http://localhost:8080/cb')).toBe(true);
    expect(isAllowedRedirectUri('http://127.0.0.1/cb')).toBe(true);
    expect(isAllowedRedirectUri('http://evil.example/cb')).toBe(false);
    expect(isAllowedRedirectUri('https://a.example/cb#frag')).toBe(false);
    expect(isAllowedRedirectUri('javascript:alert(1)')).toBe(false);
    expect(isAllowedRedirectUri(['https://a.example'])).toBe(false);
  });
});

describe('isConnectionLive', () => {
  const access = (sessionsRevokedAt: number | null) => ({
    role: 'USER' as const,
    sessionsRevokedAt,
    signedOutAt: null,
    brandMemberships: [],
    locationMemberships: [],
    permissions: {},
  });
  const now = new Date('2026-12-22T10:00:00.000Z');
  const connection = {
    createdAt: new Date('2026-12-22T09:00:00.700Z'),
    expiresAt: null,
    revokedAt: null,
  };

  it('stops on a password reset in the same second as the connection', () => {
    expect(isConnectionLive(connection, access(null), now)).toBe(true);
    expect(
      isConnectionLive(
        connection,
        access(Date.parse('2026-12-22T09:00:00.000Z')),
        now,
      ),
    ).toBe(false);
    expect(
      isConnectionLive(
        connection,
        access(Date.parse('2026-12-22T08:59:59.000Z')),
        now,
      ),
    ).toBe(true);
  });

  it('stops when revoked, past its end of life or without its person', () => {
    expect(
      isConnectionLive({ ...connection, revokedAt: now }, access(null), now),
    ).toBe(false);
    expect(
      isConnectionLive({ ...connection, expiresAt: now }, access(null), now),
    ).toBe(false);
    expect(isConnectionLive(connection, null, now)).toBe(false);
  });
});
