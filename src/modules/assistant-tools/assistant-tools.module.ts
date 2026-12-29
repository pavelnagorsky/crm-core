import { Module } from '@nestjs/common';
import { RateLimitModule } from '../../shared/rate-limit/rate-limit.module.js';
import { LocationModule } from '../location/location.module.js';
import {
  ADMIN_API_PROVIDERS,
  ADMIN_API_TOOL_IMPORTS,
  ADMIN_API_TOOLS,
} from './admin-api/admin-api-tools.js';
import { ASSISTANT_TOOLS } from './constants/assistant-tools.token.js';
import { AssistantTool } from './interfaces/assistant-tool.interface.js';
import { AiUsageService } from './services/ai-usage.service.js';
import { ClosedTime } from './services/closed-time.service.js';
import { ToolCallLogService } from './services/tool-call-log.service.js';
import { ToolExecutor } from './services/tool-executor.service.js';
import { ToolRateLimiter } from './services/tool-rate-limiter.service.js';
import {
  ACTIONS_PROVIDERS,
  ACTIONS_TOOL_IMPORTS,
  ACTIONS_TOOLS,
} from './tools/actions/actions-tools.js';
import {
  INSIGHTS_TOOL_IMPORTS,
  INSIGHTS_TOOLS,
} from './tools/insights/insights-tools.js';
import {
  OPERATIONS_TOOL_IMPORTS,
  OPERATIONS_TOOLS,
} from './tools/operations/operations-tools.js';
import { InsightsSectionsModule } from './tools/insights/insights-sections.module.js';
import { OpenedRecordText } from './services/opened-record-text.service.js';
import { AiToolUsageService } from './services/ai-tool-usage.service.js';

const TOOLS = [
  ...OPERATIONS_TOOLS,
  ...INSIGHTS_TOOLS,
  ...ACTIONS_TOOLS,
  ...ADMIN_API_TOOLS,
];

/**
 * Tools of AI agents over the domain services, one file per tool, and the one path of a call (`ToolExecutor`).
 * Only channel modules import it: `mcp` and `assistant-chat`. Domain modules never import it.
 */
@Module({
  imports: [
    LocationModule,
    RateLimitModule,
    ...OPERATIONS_TOOL_IMPORTS,
    ...INSIGHTS_TOOL_IMPORTS,
    ...ACTIONS_TOOL_IMPORTS,
    ...ADMIN_API_TOOL_IMPORTS,
  ],
  providers: [
    ToolExecutor,
    ToolRateLimiter,
    ToolCallLogService,
    AiUsageService,
    ClosedTime,
    ...ADMIN_API_PROVIDERS,
    ...ACTIONS_PROVIDERS,
    ...TOOLS,
    {
      provide: ASSISTANT_TOOLS,
      useFactory: (...tools: AssistantTool[]) => tools,
      inject: TOOLS,
    },
    AiToolUsageService,
    OpenedRecordText,
  ],
  exports: [
    ToolExecutor,
    AiUsageService,
    AiToolUsageService,
    InsightsSectionsModule,
    OpenedRecordText,
  ],
})
export class AssistantToolsModule {}
