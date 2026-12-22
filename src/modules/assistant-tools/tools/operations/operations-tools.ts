import { DynamicModule, ForwardReference, Type } from '@nestjs/common';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';

/** Context, day, bookings, free time, services, staff: domain modules they read. */
export const OPERATIONS_TOOL_IMPORTS: (
  Type | DynamicModule | ForwardReference
)[] = [];

/** Tool providers of this group. */
export const OPERATIONS_TOOLS: Type<AssistantTool>[] = [];
