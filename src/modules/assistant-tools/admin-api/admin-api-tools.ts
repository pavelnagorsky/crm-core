import { DynamicModule, ForwardReference, Type } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module.js';
import { OpenApiDocumentStore } from '../../../shared/openapi/openapi-document.store.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { AdminApiClient } from './services/admin-api-client.service.js';
import { OpenApiOperationsService } from './services/openapi-operations.service.js';
import { ApiCallTool } from './tools/api-call.tool.js';
import { ApiDescribeTool } from './tools/api-describe.tool.js';
import { ApiSearchTool } from './tools/api-search.tool.js';

/** api_search, api_describe, api_call and their helpers. */
export const ADMIN_API_TOOL_IMPORTS: (
  Type | DynamicModule | ForwardReference
)[] = [AuthModule];

export const ADMIN_API_PROVIDERS: Type[] = [
  OpenApiDocumentStore,
  OpenApiOperationsService,
  AdminApiClient,
];

export const ADMIN_API_TOOLS: Type<AssistantTool>[] = [
  ApiSearchTool,
  ApiDescribeTool,
  ApiCallTool,
];
