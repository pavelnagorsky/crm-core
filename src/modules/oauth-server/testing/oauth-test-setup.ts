import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { McpUrls } from '../services/mcp-urls.service.js';

export const MCP_URL = 'https://mcp.klendo.test';
export const MCP_SECRET = 'test-mcp-access-secret';
export const CABINET_SECRET = 'test-access-secret';
export const CABINET_URL = 'https://klendo.test';
export const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
export const CHALLENGE = createHash('sha256')
  .update(VERIFIER)
  .digest('base64url');

export function testConfig(): ConfigService {
  return new ConfigService({
    mcp: { publicUrl: MCP_URL, accessTokenSecret: MCP_SECRET },
    jwt: { accessTokenSecret: CABINET_SECRET },
    frontend: { domain: CABINET_URL },
  });
}

export function testUrls(): McpUrls {
  return new McpUrls(testConfig());
}
