import { DynamicModule, ForwardReference, Type } from '@nestjs/common';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';

/** Reports, clients, payroll, stock, reviews: domain modules they read. */
export const INSIGHTS_TOOL_IMPORTS: (
  Type | DynamicModule | ForwardReference
)[] = [];

/** Tool providers of this group. */
export const INSIGHTS_TOOLS: Type<AssistantTool>[] = [];
