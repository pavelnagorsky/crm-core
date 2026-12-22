import { ToolContext } from '../../assistant-tools/interfaces/tool-context.interface.js';

/** What `McpAuthGuard` puts on the request for the MCP controller. */
export interface McpCallContext {
  tool: ToolContext;
  /** The brand's work is stopped: every tool answers the subscription text. */
  blocked: boolean;
}
