import { Injectable, Logger } from '@nestjs/common';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
  CallToolResult,
  createMcpHandler,
  ListToolsResult,
  McpRequestContext,
  Server,
} from '@modelcontextprotocol/server';
import type { Response } from 'express';
import { z } from 'zod';
import { ToolKind } from '../../assistant-tools/enums/tool-kind.enum.js';
import { ToolExecutor } from '../../assistant-tools/services/tool-executor.service.js';
import {
  BRAND_BLOCKED_TEXT,
  DESTRUCTIVE_TOOLS,
  MCP_SERVER_INFO,
} from '../constants/mcp.constants.js';
import { McpCallContext } from '../interfaces/mcp-call-context.interface.js';
import { McpRequest } from '../interfaces/mcp-request.interface.js';

/**
 * The MCP protocol over the official SDK, without sessions: every POST gets a fresh server from the factory, for both
 * the 2026-07-28 revision and the 2025 ones (stateless legacy serving). The server only lists and calls tools through
 * `ToolExecutor`; who acts comes from `McpAuthGuard` through the SDK's pass-through auth info.
 */
@Injectable()
export class McpProtocolService {
  private readonly logger = new Logger(McpProtocolService.name);
  private readonly node: ReturnType<typeof toNodeHandler>;

  constructor(private readonly executor: ToolExecutor) {
    const onerror = (error: Error) =>
      this.logger.warn(`MCP request failed: ${error.message}`);
    const handler = createMcpHandler((request) => this.server(request), {
      legacy: 'stateless',
      onerror,
    });
    this.node = toNodeHandler(handler, { onerror });
  }

  handle(
    request: McpRequest,
    response: Response,
    mcp: McpCallContext,
  ): Promise<void> {
    const node = Object.assign(request, {
      auth: {
        token: '',
        clientId: mcp.tool.callerId,
        scopes: [],
        extra: { mcp },
      },
    });
    return this.node(node, response, request.body);
  }

  private server(request: McpRequestContext): Server {
    const mcp = request.authInfo?.extra?.mcp as McpCallContext | undefined;
    if (!mcp) throw new Error('MCP call without a connection context');
    const server = new Server(MCP_SERVER_INFO, {
      capabilities: { tools: {} },
      instructions:
        'Klendo is a CRM for beauty salons. Answers are in Russian. Call get_context first to learn the salon, ' +
        'its locations and what this connection may do.',
    });
    server.setRequestHandler('tools/list', () => this.list(mcp));
    server.setRequestHandler('tools/call', (call) =>
      this.call(mcp, call.params.name, call.params.arguments),
    );
    return server;
  }

  private list(mcp: McpCallContext): ListToolsResult {
    return {
      tools: this.executor.visible(mcp.tool).map((tool) => ({
        name: tool.name,
        // The dialogue of Klendo shows a button instead; an outside agent has to ask with words.
        description:
          tool.kind === ToolKind.WRITE
            ? `${tool.description} Ask the person before calling.`
            : tool.description,
        inputSchema: z.toJSONSchema(tool.input, {
          io: 'input',
          unrepresentable: 'any',
        }) as ListToolsResult['tools'][number]['inputSchema'],
        annotations: {
          readOnlyHint: tool.kind === ToolKind.READ,
          ...(DESTRUCTIVE_TOOLS.has(tool.name)
            ? { destructiveHint: true }
            : {}),
        },
      })),
    };
  }

  private async call(
    mcp: McpCallContext,
    name: string,
    input: unknown,
  ): Promise<CallToolResult> {
    if (mcp.blocked)
      return {
        content: [{ type: 'text', text: BRAND_BLOCKED_TEXT }],
        isError: true,
      };
    const result = await this.executor.execute(name, input, {
      ...mcp.tool,
      now: new Date(),
    });
    return {
      content: [{ type: 'text', text: result.text }],
      isError: !!result.isError,
    };
  }
}
