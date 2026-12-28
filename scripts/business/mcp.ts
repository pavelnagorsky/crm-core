import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Api } from './api.js';

const RETURN_TO = 'http://localhost/callback';
const base64 = (value: Buffer) => value.toString('base64url');

async function answerOf(response: Response): Promise<any> {
  const text = await response.text();
  if (!response.ok) throw new Error(`MCP ${response.url}: ${response.status} ${text.slice(0, 300)}`);
  return JSON.parse(text.startsWith('{') ? text : text.slice(text.indexOf('data:') + 5));
}

/** Connects as any AI agent does: the owner of the salon allows access to it. The token is kept for its hour. */
async function connect(owner: Api, mcp: string, brand: { brandId: string; locationId: string }, file: URL): Promise<string> {
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, 'utf8'));
    if (kept.brandId === brand.brandId && kept.until > Date.now()) return kept.token;
  }
  const { client_id } = await answerOf(await fetch(`${mcp}/oauth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Klendo demo', redirect_uris: [RETURN_TO] }),
  }));
  const verifier = base64(randomBytes(32));
  const query = new URLSearchParams({
    client_id, redirect_uri: RETURN_TO, response_type: 'code', state: 'demo', code_challenge_method: 'S256',
    code_challenge: base64(createHash('sha256').update(verifier).digest()),
  });
  const consent = (await fetch(`${mcp}/oauth/authorize?${query}`, { redirect: 'manual' })).headers.get('location') ?? '';
  const request = consent.split('#request=')[1];
  if (!request) throw new Error(`MCP не принял подключение: ${consent}`);
  const { redirectUrl } = await owner.post(`/oauth/requests/${request}/approve`, {
    brandId: brand.brandId, locationIds: [brand.locationId], level: 'WRITE',
  });
  const tokens = await answerOf(await fetch(`${mcp}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id, redirect_uri: RETURN_TO, code_verifier: verifier,
      code: new URL(redirectUrl).searchParams.get('code')!,
    }),
  }));
  writeFileSync(file, JSON.stringify({ brandId: brand.brandId, token: tokens.access_token, until: Date.now() + (tokens.expires_in - 60) * 1000 }));
  return tokens.access_token;
}

/** One call of a tool, or the list of tools when none is named. */
export async function callMcp(
  owner: Api, mcp: string, brand: { brandId: string; locationId: string }, file: URL, tool?: string, input = '{}',
): Promise<string> {
  const token = await connect(owner, mcp, brand, file);
  const { result, error } = await answerOf(await fetch(mcp, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1,
      ...(tool ? { method: 'tools/call', params: { name: tool, arguments: JSON.parse(input) } } : { method: 'tools/list' }),
    }),
  }));
  if (error) throw new Error(`MCP ${tool}: ${error.message}`);
  if (!tool) return result.tools.map((one: any) => `${one.name}(${Object.keys(one.inputSchema.properties ?? {}).join(', ')})`).join('\n');
  return result.content.map((one: any) => one.text).join('\n');
}
