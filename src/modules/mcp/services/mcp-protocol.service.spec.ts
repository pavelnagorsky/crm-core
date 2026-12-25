import type { Response } from 'express';
import { z } from 'zod';
import { AiAccessLevel } from '@prisma/client';
import { ToolAudience } from '../../assistant-tools/enums/tool-audience.enum.js';
import { ToolKind } from '../../assistant-tools/enums/tool-kind.enum.js';
import { ToolExecutor } from '../../assistant-tools/services/tool-executor.service.js';
import { BRAND_BLOCKED_TEXT } from '../constants/mcp.constants.js';
import { McpCallContext } from '../interfaces/mcp-call-context.interface.js';
import { McpRequest } from '../interfaces/mcp-request.interface.js';
import { McpProtocolService } from './mcp-protocol.service.js';

const tools = [
  {
    name: 'get_day',
    description: 'Day',
    input: z.object({ date: z.string().optional() }),
    kind: ToolKind.READ,
  },
  {
    name: 'api_call',
    description: 'Call',
    input: z.object({ method: z.string() }),
    kind: ToolKind.WRITE,
  },
];

function mcp(blocked = false): McpCallContext {
  return {
    blocked,
    tool: {
      user: {
        sub: 'user-1',
        role: 'USER',
        brandMemberships: [],
        locationMemberships: [],
      },
      callerId: 'connection-1',
      connectionId: 'connection-1',
      audiences: [ToolAudience.SALON],
      level: AiAccessLevel.READ,
      clientName: 'ChatGPT',
      brandId: 'brand-1',
      locationIds: ['loc-1'],
      now: new Date(),
    },
  };
}

type RpcAnswer = {
  result: {
    serverInfo: { name: string };
    capabilities: Record<string, unknown>;
    tools: unknown[];
  } & Record<string, unknown>;
};

/** Posts one JSON-RPC message through the Node adapter and returns the JSON answer. */
async function post(
  service: McpProtocolService,
  ctx: McpCallContext,
  body: unknown,
): Promise<RpcAnswer> {
  const chunks: string[] = [];
  let status = 0;
  const response = {
    writeHead: (code: number) => {
      status = code;
      return response;
    },
    write: (chunk: string | Uint8Array) =>
      chunks.push(
        typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(),
      ),
    end: (chunk?: string | Uint8Array) => {
      if (chunk)
        chunks.push(
          typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(),
        );
    },
    on: () => response,
    once: () => response,
  };
  const request = {
    method: 'POST',
    url: '/mcp',
    headers: {
      host: 'mcp.klendo.test',
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
    },
    body,
    async *[Symbol.asyncIterator]() {},
  };
  await service.handle(
    request as unknown as McpRequest,
    response as unknown as Response,
    ctx,
  );
  const text = chunks.join('');
  expect(status).toBe(200);
  const json = text.startsWith('{')
    ? text
    : text
        .split('\n')
        .find((line) => line.startsWith('data: '))!
        .slice(6);
  return JSON.parse(json) as RpcAnswer;
}

describe('McpProtocolService', () => {
  const executor = {
    visible: vi.fn(() => tools),
    execute: vi.fn(async () => ({ text: 'Сегодня 5 записей', isError: false })),
  };
  const service = new McpProtocolService(executor as unknown as ToolExecutor);

  it('answers the 2025 handshake without a session', async () => {
    const answer = await post(service, mcp(), {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      },
    });
    expect(answer.result.serverInfo.name).toBe('klendo');
    expect(answer.result.capabilities.tools).toBeDefined();
  });

  it('lists the tools visible to the context with JSON Schema and hints', async () => {
    const answer = await post(service, mcp(), {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });
    expect(answer.result.tools).toEqual([
      expect.objectContaining({
        name: 'get_day',
        inputSchema: expect.objectContaining({
          type: 'object',
          properties: { date: { type: 'string' } },
        }),
        annotations: { readOnlyHint: true },
      }),
      expect.objectContaining({
        name: 'api_call',
        annotations: { readOnlyHint: false, destructiveHint: true },
      }),
    ]);
  });

  it('calls a tool through the executor and answers its text', async () => {
    const answer = await post(service, mcp(), {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_day', arguments: { date: 'сегодня' } },
    });
    expect(executor.execute).toHaveBeenCalledWith(
      'get_day',
      { date: 'сегодня' },
      expect.objectContaining({ connectionId: 'connection-1' }),
    );
    expect(answer.result).toEqual({
      content: [{ type: 'text', text: 'Сегодня 5 записей' }],
      isError: false,
    });
  });

  it('answers every tool of a stopped brand with the subscription text', async () => {
    executor.execute.mockClear();
    const answer = await post(service, mcp(true), {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'get_day', arguments: {} },
    });
    expect(answer.result).toEqual({
      content: [{ type: 'text', text: BRAND_BLOCKED_TEXT }],
      isError: true,
    });
    expect(executor.execute).not.toHaveBeenCalled();
  });
});
