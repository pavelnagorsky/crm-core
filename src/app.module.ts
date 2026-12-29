import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerStorage } from '@nestjs/throttler';
import { appRole, runsBackgroundWork } from './config/app-role.config.js';
import configuration from './config/configuration.js';
import { loggerConfig } from './config/logger.config.js';
import { throttlerConfig } from './config/throttler.config.js';
import { DatabaseModule } from './database/database.module.js';
import { AccessManagementModule } from './modules/access-management/access-management.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BookingChannelsModule } from './modules/booking-channels/booking-channels.module.js';
import { BookingsAnalyticsModule } from './modules/bookings/analytics/bookings-analytics.module.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { PricingCabinetModule } from './modules/pricing/pricing-cabinet.module.js';
import { BrandApiModule } from './modules/brand/api/brand-api.module.js';
import { CalendarApiModule } from './modules/calendar/api/calendar-api.module.js';
import { ClientHistoryModule } from './modules/client-card/history/client-history.module.js';
import { ClientStatsModule } from './modules/client-card/stats/client-stats.module.js';
import { ClientsAnalyticsModule } from './modules/clients/analytics/clients-analytics.module.js';
import { ClientsModule } from './modules/clients/clients.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { FilesModule } from './modules/files/files.module.js';
import { BillingAdminModule } from './modules/billing/admin/billing-admin.module.js';
import { BillingOwnerModule } from './modules/billing/owner/billing-owner.module.js';
import { BillingJobsModule } from './modules/billing/jobs/billing-jobs.module.js';
import { HistoryImportModule } from './modules/history-import/history-import.module.js';
import { GroupSessionsModule } from './modules/group-sessions/group-sessions.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { LocationModule } from './modules/location/location.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PayrollModule } from './modules/payroll/payroll.module.js';
import { PayrollSyncModule } from './modules/payroll-sync/payroll-sync.module.js';
import { ClientNotificationsModule } from './modules/client-notifications/client-notifications.module.js';
import { ClientLoyaltyNoticesModule } from './modules/client-notifications/loyalty/client-loyalty-notices.module.js';
import { StaffNotificationsModule } from './modules/staff-notifications/staff-notifications.module.js';
import { DomainEventsModule } from './modules/domain-events/domain-events.module.js';
import { CertificateLookupModule } from './modules/loyalty/lookup/certificate-lookup.module.js';
import { LoyaltyBonusesModule } from './modules/loyalty-bonuses/loyalty-bonuses.module.js';
import { LoyaltyCabinetModule } from './modules/loyalty-cabinet/loyalty-cabinet.module.js';
import { LoyaltyModule } from './modules/loyalty/loyalty.module.js';
import { MailingsModule } from './modules/mailings/mailings.module.js';
import { GuestPageModule } from './modules/guest-page/guest-page.module.js';
import { LoyaltyPublicModule } from './modules/loyalty-public/loyalty-public.module.js';
import { ProductsAnalyticsModule } from './modules/products/analytics/products-analytics.module.js';
import { ProductImportModule } from './modules/product-import/product-import.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { ReviewImportModule } from './modules/reviews/import/review-import.module.js';
import { ServicesModule } from './modules/services/services.module.js';
import { SmsConnectionModule } from './modules/sms-connection/sms-connection.module.js';
import { StaffInsightsModule } from './modules/staff-insights/staff-insights.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { OverviewModule } from './modules/overview/overview.module.js';
import { SuppliersModule } from './modules/suppliers/suppliers.module.js';
import { CronModule } from './shared/cron/cron.module.js';
import { AppThrottlerGuard } from './shared/guards/app-throttler.guard.js';
import { MetricsModule } from './shared/metrics/metrics.module.js';
import { RedisModule } from './shared/redis/redis.module.js';
import { ThrottlerStorageModule } from './shared/throttling/throttler-storage.module.js';
import { THROTTLER_STORAGE } from './shared/throttling/throttler-storage.token.js';
import { LocationSetupModule } from './modules/location-setup/location-setup.module.js';
import { AiNoticesModule } from './modules/ai-allowance/ai-notices.module.js';
import { ClientAiModule } from './modules/ai-allowance/client-ai.module.js';
import { AiSpendingReportModule } from './modules/ai-allowance/ai-spending-report.module.js';
import { AssistantChatModule } from './modules/assistant-chat/assistant-chat.module.js';
import { McpModule } from './modules/mcp/mcp.module.js';
import { ClientBotModule } from './modules/client-bot/client-bot.module.js';
import { ClientBotBookingModule } from './modules/client-bot-booking/client-bot-booking.module.js';
import { TeamBotInvitesModule } from './modules/team-bot-invites/team-bot-invites.module.js';
import { TeamBotReportsModule } from './modules/team-bot-reports/team-bot-reports.module.js';
import { TeamBotModule } from './modules/team-bot/team-bot.module.js';
import { ClientBotConversationsModule } from './modules/client-bot-conversations/client-bot-conversations.module.js';
import { ClientBotDialogsModule } from './modules/client-bot-dialogs/client-bot-dialogs.module.js';
import { TelegramModule } from './modules/telegram/telegram.module.js';
import { PlatformNotesModule } from './modules/platform-notes/platform-notes.module.js';
import { PlatformRequestsModule } from './modules/platform-requests/platform-requests.module.js';
import { PlatformSmsModule } from './modules/platform-sms/platform-sms.module.js';
import { PlatformUsersModule } from './modules/platform-users/platform-users.module.js';
import { PlatformAnalyticsModule } from './modules/platform-analytics/platform-analytics.module.js';
import { PlatformActivityModule } from './modules/platform-activity/platform-activity.module.js';
import { PlatformBusinessesModule } from './modules/platform-businesses/platform-businesses.module.js';
import { PlatformHealthModule } from './modules/platform-health/platform-health.module.js';
import { PlatformOverviewModule } from './modules/platform-overview/platform-overview.module.js';

@Module({
  imports: [
    AccessManagementModule,
    ConfigModule.forRoot({
      load: [configuration],
      isGlobal: true,
      cache: true,
    }),
    // Read at import time (main.ts loads `dotenv/config` before AppModule). Without ScheduleModule, `@Cron` stays inert metadata.
    ...(runsBackgroundWork(appRole()) ? [ScheduleModule.forRoot()] : []),
    ThrottlerModule.forRootAsync({
      imports: [ThrottlerStorageModule],
      inject: [THROTTLER_STORAGE],
      useFactory: (storage: ThrottlerStorage) => ({
        ...throttlerConfig,
        storage,
      }),
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: loggerConfig,
    }),
    DomainEventsModule,
    DatabaseModule,
    RedisModule,
    MetricsModule,
    CronModule,
    NotificationsModule,
    AuthModule,
    BrandApiModule,
    LocationModule,
    StaffModule,
    StaffInsightsModule,
    OverviewModule,
    LocationSetupModule,
    McpModule,
    ServicesModule,
    CalendarApiModule,
    ClientsModule,
    ClientsAnalyticsModule,
    ClientStatsModule,
    ClientHistoryModule,
    BookingsModule,
    GroupSessionsModule,
    PricingCabinetModule,
    BookingChannelsModule,
    BookingsAnalyticsModule,
    AuditModule,
    HealthModule,
    HistoryImportModule,
    FilesModule,
    BillingOwnerModule,
    BillingAdminModule,
    BillingJobsModule,
    ReviewImportModule,
    DashboardModule,
    PayrollModule,
    PayrollSyncModule,
    ProductsModule,
    ProductsAnalyticsModule,
    SuppliersModule,
    InventoryModule,
    ProductImportModule,
    OrdersModule,
    SmsConnectionModule,
    ClientNotificationsModule,
    StaffNotificationsModule,
    LoyaltyModule,
    MailingsModule,
    LoyaltyCabinetModule,
    LoyaltyBonusesModule,
    ClientLoyaltyNoticesModule,
    CertificateLookupModule,
    GuestPageModule,
    LoyaltyPublicModule,
    TelegramModule,
    ClientBotModule,
    ClientBotBookingModule,
    ClientBotConversationsModule,
    TeamBotModule,
    TeamBotInvitesModule,
    TeamBotReportsModule,
    ClientBotDialogsModule,
    AiNoticesModule,
    AiSpendingReportModule,
    ClientAiModule,
    AssistantChatModule,
    PlatformNotesModule,
    PlatformRequestsModule,
    PlatformSmsModule,
    PlatformUsersModule,
    PlatformActivityModule,
    PlatformAnalyticsModule,
    PlatformBusinessesModule,
    PlatformHealthModule,
    PlatformOverviewModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class AppModule {}
