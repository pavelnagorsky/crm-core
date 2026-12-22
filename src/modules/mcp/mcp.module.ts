import { Module } from '@nestjs/common';
import { AssistantToolsModule } from '../assistant-tools/assistant-tools.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { OAuthServerModule } from '../oauth-server/oauth-server.module.js';
import { AdminAiUsageController } from './controllers/admin-ai-usage.controller.js';
import { McpController } from './controllers/mcp.controller.js';
import { McpContextService } from './services/mcp-context.service.js';
import { McpProtocolService } from './services/mcp-protocol.service.js';

/**
 * The MCP endpoint for AI agents: token check, the acting person narrowed to the connection, the protocol adapter
 * over `ToolExecutor`, and the admin statistics. Access and JWT come from the global `AuthModule`.
 */
@Module({
  imports: [AssistantToolsModule, OAuthServerModule, BillingCoreModule],
  controllers: [McpController, AdminAiUsageController],
  providers: [McpContextService, McpProtocolService],
})
export class McpModule {}
