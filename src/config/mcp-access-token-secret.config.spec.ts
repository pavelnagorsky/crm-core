import { mcpAccessTokenSecret } from './mcp-access-token-secret.config.js';

describe('mcpAccessTokenSecret', () => {
  it('reads a secret of its own', () => {
    expect(mcpAccessTokenSecret(' mcp-secret ', 'cabinet-secret')).toBe(
      'mcp-secret',
    );
  });

  it.each([undefined, '', '  '])('requires a secret: %j', (value) => {
    expect(() => mcpAccessTokenSecret(value, 'cabinet-secret')).toThrow(
      'MCP_ACCESS_TOKEN_SECRET is required',
    );
  });

  it('refuses the secret of cabinet tokens', () => {
    expect(() => mcpAccessTokenSecret('same', ' same ')).toThrow(
      'must differ from ACCESS_TOKEN_SECRET',
    );
  });
});
