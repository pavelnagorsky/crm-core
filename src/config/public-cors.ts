import { CorsOptions, CorsOptionsDelegate, CorsRequest } from 'cors';
import { corsConfig } from './cors.config.js';

const publicCors: CorsOptions = {
  origin: true,
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'X-Widget-Page-Url',
    'X-Phone-Token',
    'X-Request-Id',
  ],
  optionsSuccessStatus: 200,
  exposedHeaders: ['X-Request-Id'],
};

/**
 * AI agent programs call `/mcp/*` from their servers with a bearer token and no cookies. The MCP endpoint itself
 * refuses any request with an Origin header; the OAuth and metadata routes answer any origin.
 */
const mcpCors: CorsOptions = {
  origin: true,
  credentials: false,
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Authorization',
    'Content-Type',
    'Accept',
    'MCP-Protocol-Version',
    'Mcp-Method',
    'Mcp-Name',
    'Last-Event-ID',
  ],
  optionsSuccessStatus: 200,
  exposedHeaders: ['WWW-Authenticate', 'MCP-Protocol-Version'],
};

/**
 * Routes of the MCP host, with the two local metadata aliases `/.well-known/oauth-*`. Express matches routes
 * case-insensitively, so `/MCP` reaches the same controllers.
 */
export function isMcpPath(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower === '/mcp' ||
    lower.startsWith('/mcp/') ||
    lower.startsWith('/.well-known/oauth-')
  );
}

export function isPublicApiPath(path: string): boolean {
  return (
    path === '/public' ||
    path.startsWith('/public/') ||
    path.endsWith('/public') ||
    path.includes('/public/')
  );
}

export function corsFor(path: string): CorsOptions {
  if (isMcpPath(path)) return mcpCors;
  return isPublicApiPath(path) ? publicCors : corsConfig;
}

export const corsOptionsDelegate: CorsOptionsDelegate = (req, callback) => {
  const path = (req as CorsRequest & { path?: string }).path ?? '';
  callback(null, corsFor(path));
};
