import { DynamicModule, ForwardReference, Type } from '@nestjs/common';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';

/** api_search, api_describe, api_call and their helpers. */
export const ADMIN_API_TOOL_IMPORTS: (
  Type | DynamicModule | ForwardReference
)[] = [];

export const ADMIN_API_PROVIDERS: Type[] = [];

export const ADMIN_API_TOOLS: Type<AssistantTool>[] = [];
