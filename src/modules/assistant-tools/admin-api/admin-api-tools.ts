import { DynamicModule, ForwardReference, Type } from '@nestjs/common';
import { OpenApiDocumentStore } from '../../../shared/openapi/openapi-document.store.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { AdminApiClient } from './services/admin-api-client.service.js';
import { OpenApiOperationsService } from './services/openapi-operations.service.js';
import { ApiCallTool } from './tools/api-call.tool.js';
import { AdminApiService } from './services/admin-api.service.js';
import { ApiReadTool } from './tools/api-read.tool.js';
import { ApiDescribeTool } from './tools/api-describe.tool.js';
import { ApiSearchTool } from './tools/api-search.tool.js';

/** api_search, api_describe, api_read, api_call and their helpers; `AuthService` of the client comes from the global `AuthModule`. */
export const ADMIN_API_TOOL_IMPORTS: (
  Type | DynamicModule | ForwardReference
)[] = [];

export const ADMIN_API_PROVIDERS: Type[] = [
  OpenApiDocumentStore,
  OpenApiOperationsService,
  AdminApiClient,
  AdminApiService,
];

export const ADMIN_API_TOOLS: Type<AssistantTool>[] = [
  ApiSearchTool,
  ApiDescribeTool,
  ApiReadTool,
  ApiCallTool,
];
