import { DynamicModule, ForwardReference, Type } from '@nestjs/common';
import { I18nModule } from '../../../../shared/i18n/i18n.module.js';
import { ClientHistoryModule } from '../../../client-card/history/client-history.module.js';
import { ClientStatsModule } from '../../../client-card/stats/client-stats.module.js';
import { ClientFinderModule } from '../../../clients/finder/client-finder.module.js';
import { ClientsModule } from '../../../clients/clients.module.js';
import { InventoryModule } from '../../../inventory/inventory.module.js';
import { LoyaltyModule } from '../../../loyalty/loyalty.module.js';
import { MailingsModule } from '../../../mailings/mailings.module.js';
import { PayrollModule } from '../../../payroll/payroll.module.js';
import { ReviewsModule } from '../../../reviews/reviews.module.js';
import { StaffModule } from '../../../staff/staff.module.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { FindClientsTool } from './find-clients.tool.js';
import { GetClientTool } from './get-client.tool.js';
import { GetPayrollTool } from './get-payroll.tool.js';
import { GetReportTool } from './get-report.tool.js';
import { InsightsSectionsModule } from './insights-sections.module.js';
import { ListReviewsTool } from './list-reviews.tool.js';
import { ListStockTool } from './list-stock.tool.js';

/** Reports, clients, payroll, stock, reviews: domain modules they read. */
export const INSIGHTS_TOOL_IMPORTS: (
  Type | DynamicModule | ForwardReference
)[] = [
  ClientFinderModule,
  ClientHistoryModule,
  ClientStatsModule,
  ClientsModule,
  I18nModule,
  InsightsSectionsModule,
  InventoryModule,
  LoyaltyModule,
  MailingsModule,
  PayrollModule,
  ReviewsModule,
  StaffModule,
];

/** Tool providers of this group. */
export const INSIGHTS_TOOLS: Type<AssistantTool>[] = [
  GetReportTool,
  FindClientsTool,
  GetClientTool,
  GetPayrollTool,
  ListStockTool,
  ListReviewsTool,
];
