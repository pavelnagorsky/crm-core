import { Module } from '@nestjs/common';
import { BookingPageLinksModule } from '../booking-channels/booking-page-links.module.js';
import { BookingClientTokenModule } from '../bookings/booking-client-token.module.js';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { GroupSessionsModule } from '../group-sessions/group-sessions.module.js';
import { LocationModule } from '../location/location.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { SmsConnectionModule } from '../sms-connection/sms-connection.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { ClientNotificationsController } from './controllers/client-notifications.controller.js';
import { SmsStatusCron } from './jobs/sms-status.cron.js';
import { BookingEmailService } from './services/booking-email.service.js';
import { BookingNoticePreviewService } from './services/booking-notice-preview.service.js';
import { BookingNoticeService } from './services/booking-notice.service.js';
import { BookingReminderService } from './services/booking-reminder.service.js';
import { BookingShortLinkService } from './services/booking-short-link.service.js';
import { BookingSmsOutlookService } from './services/booking-sms-outlook.service.js';
import { BookingSmsService } from './services/booking-sms.service.js';
import { ClientNotificationSettingsService } from './services/client-notification-settings.service.js';
import { ClientNotificationsFacade } from './client-notifications.facade.js';
import { ClientNotificationsService } from './services/client-notifications.service.js';
import { SeriesNoticeReader } from './services/series-notice-reader.service.js';
import { SeriesNoticeService } from './services/series-notice.service.js';
import { SmsBookingReader } from './services/sms-booking-reader.service.js';
import { SmsDeliveryService } from './services/sms-delivery.service.js';
import { SmsFailureService } from './services/sms-failure.service.js';
import { SmsLocationService } from './services/sms-location.service.js';
import { SmsMailingReader } from './services/sms-mailing-reader.service.js';
import { SmsMessageService } from './services/sms-message.service.js';
import { SmsLogRetentionCron } from './jobs/sms-log-retention.cron.js';
import { SmsOutboxService } from './services/sms-outbox.service.js';
import { SmsQueueService } from './services/sms-queue.service.js';
import { SmsReadyConnectionService } from './services/sms-ready-connection.service.js';
import { SmsTestService } from './services/sms-test.service.js';
import { BookingEventsSubscriber } from './subscribers/booking-events.subscriber.js';
import { BookingNoticeScheduler } from './subscribers/booking-notice-scheduler.subscriber.js';
import { BookingNoticeSender } from './subscribers/booking-notice-sender.subscriber.js';
import { BookingPendingEmailsSubscriber } from './subscribers/booking-pending-emails.subscriber.js';
import { BookingReminderScheduler } from './subscribers/booking-reminder-scheduler.subscriber.js';
import { BookingReminderSender } from './subscribers/booking-reminder-sender.subscriber.js';
import { GroupSeriesNoticeSender } from './subscribers/group-series-notice-sender.subscriber.js';

/**
 * Client SMS and booking emails: settings, texts, night, reminders (a row and a delayed event per booking), queue, log and delivery
 * statuses. Booking events reach the client through `BookingEventsSubscriber`; staff changes wait
 * out the undo window in `BookingNoticeScheduler` and go out from `BookingNoticeSender`.
 */
@Module({
  imports: [
    SmsConnectionModule,
    LocationModule,
    StaffModule,
    ReviewsModule,
    NotificationsModule,
    BookingClientTokenModule,
    JobQueueModule,
    BookingPageLinksModule,
    GroupSessionsModule,
  ],
  controllers: [ClientNotificationsController],
  providers: [
    BookingEmailService,
    BookingEventsSubscriber,
    BookingNoticePreviewService,
    BookingNoticeScheduler,
    BookingNoticeSender,
    BookingNoticeService,
    BookingPendingEmailsSubscriber,
    BookingReminderScheduler,
    BookingReminderSender,
    BookingReminderService,
    BookingShortLinkService,
    BookingSmsService,
    BookingSmsOutlookService,
    ClientNotificationSettingsService,
    ClientNotificationsService,
    ClientNotificationsFacade,
    GroupSeriesNoticeSender,
    SeriesNoticeReader,
    SeriesNoticeService,
    SmsBookingReader,
    SmsDeliveryService,
    SmsFailureService,
    SmsLocationService,
    SmsMailingReader,
    SmsMessageService,
    SmsOutboxService,
    SmsLogRetentionCron,
    SmsQueueService,
    SmsReadyConnectionService,
    SmsTestService,
    SmsStatusCron,
  ],
  exports: [ClientNotificationsFacade],
})
export class ClientNotificationsModule {}
