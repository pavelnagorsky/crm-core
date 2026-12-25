import { Module } from '@nestjs/common';
import { BrandModule } from '../brand/brand.module.js';
import { AdminAiSpendingController } from './controllers/admin-ai-spending.controller.js';
import { AiSpendingReportService } from './services/ai-spending-report.service.js';

/** What the AI costs, for the administrators of Klendo. */
@Module({
  imports: [BrandModule],
  controllers: [AdminAiSpendingController],
  providers: [AiSpendingReportService],
})
export class AiSpendingReportModule {}
