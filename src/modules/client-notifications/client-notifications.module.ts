import { Module } from '@nestjs/common';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { LocationModule } from '../location/location.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { SmsConnectionModule } from '../sms-connection/sms-connection.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { StaffNotificationsModule } from '../staff-notifications/staff-notifications.module.js';
import { ClientNotificationsController } from './controllers/client-notifications.controller.js';
import { ClientRemindersCron } from './jobs/client-reminders.cron.js';
import { SmsStatusCron } from './jobs/sms-status.cron.js';
import { BookingShortLinkService } from './services/booking-short-link.service.js';
import { ClientNotificationSettingsService } from './services/client-notification-settings.service.js';
import { ClientNotificationsFacade } from './client-notifications.facade.js';
import { ClientNotificationsService } from './services/client-notifications.service.js';
import { SmsBookingReader } from './services/sms-booking-reader.service.js';
import { SmsDeliveryService } from './services/sms-delivery.service.js';
import { SmsLocationService } from './services/sms-location.service.js';
import { SmsMessageService } from './services/sms-message.service.js';
import { SmsOutboxService } from './services/sms-outbox.service.js';
import { SmsQueueService } from './services/sms-queue.service.js';
import { SmsTestService } from './services/sms-test.service.js';

/** Client SMS: settings, texts, night, reminders, queue, log and delivery statuses. */
@Module({
  imports: [
    SmsConnectionModule,
    LocationModule,
    StaffModule,
    ReviewsModule,
    StaffNotificationsModule,
    JobQueueModule,
  ],
  controllers: [ClientNotificationsController],
  providers: [
    BookingShortLinkService,
    ClientNotificationSettingsService,
    ClientNotificationsService,
    ClientNotificationsFacade,
    SmsBookingReader,
    SmsDeliveryService,
    SmsLocationService,
    SmsMessageService,
    SmsOutboxService,
    SmsQueueService,
    SmsTestService,
    ClientRemindersCron,
    SmsStatusCron,
  ],
  exports: [ClientNotificationsFacade],
})
export class ClientNotificationsModule {}
