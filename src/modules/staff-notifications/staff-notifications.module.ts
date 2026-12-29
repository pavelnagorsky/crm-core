import { Module } from '@nestjs/common';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AccessModule } from '../access/access.module.js';
import { AiAllowanceModule } from '../ai-allowance/ai-allowance.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingLatenessModule } from '../booking-lateness/booking-lateness.module.js';
import { BookingReadModule } from '../bookings/booking-read.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { CalendarApiModule } from '../calendar/api/calendar-api.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { ClientFinderModule } from '../clients/finder/client-finder.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { LocationModule } from '../location/location.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OccupancyModule } from '../occupancy/occupancy.module.js';
import { StaffInsightsModule } from '../staff-insights/staff-insights.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { TelegramSettings } from '../telegram/services/telegram-settings.service.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { UserModule } from '../user/user.module.js';
import { StaffNotificationsController } from './controllers/staff-notifications.controller.js';
import { TelegramNoticeCardsController } from './controllers/telegram-notice-cards.controller.js';
import { StaffDailyCardsCron } from './jobs/staff-daily-cards.cron.js';
import { StaffNotificationRetentionCron } from './jobs/staff-notification-retention.cron.js';
import { WeekSummaryCron } from './jobs/week-summary.cron.js';
import { LateClientAnswers } from './services/late-client-answers.service.js';
import { OpenedBookingAccess } from './services/opened-booking-access.service.js';
import { OpenedBookingCardBuilder } from './services/opened-booking-card.builder.js';
import { OpenedBookingCards } from './services/opened-booking-cards.service.js';
import { StaffDailyCardAccess } from './services/staff-daily-card-access.service.js';
import { StaffDailyCardsService } from './services/staff-daily-cards.service.js';
import { StaffDaySummaryCardBuilder } from './services/staff-day-summary-card.builder.js';
import { StaffCardAssistant } from './services/staff-card-assistant.service.js';
import { StaffNoticeCardAccess } from './services/staff-notice-card-access.service.js';
import { StaffNoticeCardBuilder } from './services/staff-notice-card.builder.js';
import { StaffNoticeReader } from './services/staff-notice-reader.service.js';
import { StaffNotificationDeliveryService } from './services/staff-notification-delivery.service.js';
import { StaffNotificationFeedService } from './services/staff-notification-feed.service.js';
import { StaffNotificationPlaceService } from './services/staff-notification-place.service.js';
import { StaffNotificationQueueService } from './services/staff-notification-queue.service.js';
import { StaffNotificationSettingsService } from './services/staff-notification-settings.service.js';
import { StaffNotificationTextService } from './services/staff-notification-text.service.js';
import { StaffNotificationService } from './services/staff-notification.service.js';
import { StaffTomorrowCardBuilder } from './services/staff-tomorrow-card.builder.js';
import { TelegramCardDetailsService } from './services/telegram-card-details.service.js';
import { TelegramRequestCardsService } from './services/telegram-request-cards.service.js';
import { WeekSummaryReader } from './services/week-summary-reader.service.js';
import { WeekSummaryRunService } from './services/week-summary-run.service.js';
import { WeekSummaryService } from './services/week-summary.service.js';
import { BookingCardsSubscriber } from './subscribers/booking-cards.subscriber.js';
import { StaffNotificationsSubscriber } from './subscribers/staff-notifications.subscriber.js';

/**
 * Staff notifications: domain events turned into the bell feed, emails and Telegram cards by the definitions, «Мои»
 * settings, colleague-change folding, delivery, the two daily messages of the bot, the weekly email. Builds what the cards say; the
 * telegram module links people and sends. Other modules publish events; only the requests of the bot are exported.
 */
@Module({
  imports: [
    AccessModule,
    AiAllowanceModule,
    BillingCoreModule,
    BookingLatenessModule,
    BookingReadModule,
    BookingsModule,
    BrandModule,
    CalendarApiModule,
    ClientFinderModule,
    ClientsModule,
    DashboardModule,
    I18nModule,
    JobQueueModule,
    LocationModule,
    NotificationsModule,
    OccupancyModule,
    StaffInsightsModule,
    StaffModule,
    TelegramModule,
    UserModule,
  ],
  controllers: [StaffNotificationsController, TelegramNoticeCardsController],
  providers: [
    StaffNotificationsSubscriber,
    BookingCardsSubscriber,
    StaffNotificationService,
    StaffNotificationSettingsService,
    StaffNotificationFeedService,
    StaffNotificationTextService,
    StaffNotificationPlaceService,
    StaffNoticeReader,
    StaffNotificationDeliveryService,
    StaffNotificationQueueService,
    StaffCardAssistant,
    StaffNoticeCardAccess,
    StaffNoticeCardBuilder,
    StaffDailyCardAccess,
    StaffDailyCardsService,
    // Reads the settings of the bot only, holds no state: `enabled` for the crons.
    TelegramSettings,
    StaffTomorrowCardBuilder,
    StaffDaySummaryCardBuilder,
    LateClientAnswers,
    OpenedBookingAccess,
    OpenedBookingCardBuilder,
    OpenedBookingCards,
    TelegramCardDetailsService,
    TelegramRequestCardsService,
    WeekSummaryReader,
    WeekSummaryRunService,
    WeekSummaryService,
    StaffDailyCardsCron,
    WeekSummaryCron,
    StaffNotificationRetentionCron,
  ],
  exports: [TelegramRequestCardsService],
})
export class StaffNotificationsModule {}
