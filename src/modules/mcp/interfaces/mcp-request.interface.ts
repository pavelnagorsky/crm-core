import type { Request } from 'express';
import { McpCallContext } from './mcp-call-context.interface.js';

export interface McpRequest extends Request {
  mcp?: McpCallContext;
}
