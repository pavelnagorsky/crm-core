import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { McpHostGuard } from './mcp-host.guard.js';

const context = (host?: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ headers: { host } }) }),
  }) as unknown as ExecutionContext;

describe('McpHostGuard', () => {
  const guard = new McpHostGuard(
    new ConfigService({ mcp: { publicUrl: 'https://mcp.klendo.test' } }),
  );

  it('lets requests to the MCP host through, in any letter case', () => {
    expect(guard.canActivate(context('mcp.klendo.test'))).toBe(true);
    expect(guard.canActivate(context('MCP.Klendo.test'))).toBe(true);
  });

  it('answers 404 on the api host or without a host', () => {
    expect(() => guard.canActivate(context('api.klendo.test'))).toThrow(
      NotFoundException,
    );
    expect(() => guard.canActivate(context(undefined))).toThrow(
      NotFoundException,
    );
  });
});
