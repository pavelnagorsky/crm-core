// What a model of the eval run uses instead of an MCP client: the same JSON-RPC over HTTP, each call logged.
//   node scripts/assistant-eval/call.mjs <question-id> list
//   node scripts/assistant-eval/call.mjs <question-id> <tool> '<json arguments>'
// `list` prints the server instructions and the tools with their input schemas, as tools/list gives them.
import { appendFileSync, mkdirSync } from 'node:fs';
import { CALLS_FILE, STATE_DIR, readState } from './lib/env.mjs';

const [qid, tool, rawArgs = '{}'] = process.argv.slice(2);
if (!qid || !tool) {
  console.error("usage: call.mjs <question-id> list | <tool> '<json arguments>'");
  process.exit(2);
}
const state = readState();
const token = state.tokens[qid];
if (!token) {
  console.error(`unknown question id ${qid}`);
  process.exit(2);
}

let id = 0;
async function rpc(method, params) {
  const res = await fetch(state.mcpUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  // A streamable HTTP answer may come as one SSE event.
  const json = text.startsWith('event:') || text.startsWith('data:')
    ? JSON.parse(text.split('\n').find((l) => l.startsWith('data:')).slice(5))
    : JSON.parse(text);
  if (json.error) throw new Error(`${json.error.code}: ${json.error.message}`);
  return json.result;
}

function log(entry) {
  mkdirSync(STATE_DIR, { recursive: true });
  appendFileSync(CALLS_FILE, `${JSON.stringify({ at: new Date().toISOString(), qid, ...entry })}\n`);
}

if (tool === 'list') {
  const init = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'assistant-eval', version: '1.0.0' },
  });
  const { tools } = await rpc('tools/list', {});
  console.log(`SERVER INSTRUCTIONS:\n${init.instructions ?? '(none)'}\n`);
  for (const t of tools) {
    console.log(`## ${t.name}${t.annotations?.destructiveHint ? ' (destructive: ask the person first)' : ''}`);
    console.log(t.description);
    console.log(`input: ${JSON.stringify(t.inputSchema.properties ?? {})}`);
    if (t.inputSchema.required?.length) console.log(`required: ${t.inputSchema.required.join(', ')}`);
    console.log('');
  }
  log({ tool: 'list' });
} else {
  let args;
  try {
    args = JSON.parse(rawArgs);
  } catch {
    console.error('arguments must be JSON');
    process.exit(2);
  }
  const result = await rpc('tools/call', { name: tool, arguments: args });
  const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
  log({ tool, args, isError: !!result.isError, text });
  console.log(result.isError ? `ERROR: ${text}` : text);
}
