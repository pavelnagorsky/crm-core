import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { ExportModule } from '../../shared/export/export.module.js';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { AccessModule } from '../access/access.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { LocationModule } from '../location/location.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { UserModule } from '../user/user.module.js';
import { StaffController } from './controllers/staff.controller.js';
import { StaffExportService } from './export/services/staff-export.service.js';
import { StaffAccessService } from './services/staff-access.service.js';
import { StaffCreationService } from './services/staff-creation.service.js';
import { StaffSeatsService } from './services/staff-seats.service.js';
import { StaffService } from './services/staff.service.js';
import { StaffScheduleService } from './services/staff-schedule.service.js';
import { StaffScheduleEndingCron } from './services/staff-schedule-ending.cron.js';

@Module({
  imports: [
    AppCacheModule,
    ExportModule,
    ServiceCatalogModule,
    LocationModule,
    I18nModule,
    AccessModule,
    UserModule,
    ReviewsModule,
    BillingCoreModule,
  ],
  controllers: [StaffController],
  providers: [
    StaffService,
    StaffCreationService,
    StaffSeatsService,
    StaffScheduleService,
    StaffAccessService,
    StaffExportService,
    StaffScheduleEndingCron,
  ],
  exports: [
    StaffService,
    StaffCreationService,
    StaffSeatsService,
    StaffScheduleService,
    StaffAccessService,
  ],
})
export class StaffModule {}
