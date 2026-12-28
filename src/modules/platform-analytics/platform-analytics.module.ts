import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { BillingDirectoryModule } from '../billing/directory/billing-directory.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { BrandDirectoryModule } from '../brand/directory/brand-directory.module.js';
import { PlatformActivityModule } from '../platform-activity/platform-activity.module.js';
import { PlatformBusinessesModule } from '../platform-businesses/platform-businesses.module.js';
import { PlatformUsersModule } from '../platform-users/platform-users.module.js';
import { PlatformAnalyticsController } from './controllers/platform-analytics.controller.js';
import { AnalyticsClientsService } from './services/analytics-clients.service.js';
import { AnalyticsGrowthService } from './services/analytics-growth.service.js';
import { AnalyticsLeadsService } from './services/analytics-leads.service.js';
import { AnalyticsMoneyService } from './services/analytics-money.service.js';
import { AnalyticsScopeService } from './services/analytics-scope.service.js';
import { AnalyticsSnapshotsService } from './services/analytics-snapshots.service.js';
import { AnalyticsUsageService } from './services/analytics-usage.service.js';
import { PlatformAnalyticsService } from './services/platform-analytics.service.js';

/** «Аналитика» of the admin panel (docs/platform-analytics.md). Owns no tables: it reads the other platform modules. */
@Module({
  imports: [
    AppCacheModule,
    BillingDirectoryModule,
    BookingsAggregatesModule,
    BrandDirectoryModule,
    PlatformActivityModule,
    PlatformBusinessesModule,
    PlatformUsersModule,
  ],
  controllers: [PlatformAnalyticsController],
  providers: [
    AnalyticsClientsService,
    AnalyticsGrowthService,
    AnalyticsLeadsService,
    AnalyticsMoneyService,
    AnalyticsScopeService,
    AnalyticsSnapshotsService,
    AnalyticsUsageService,
    PlatformAnalyticsService,
  ],
})
export class PlatformAnalyticsModule {}
