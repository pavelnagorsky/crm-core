import { BookingReadModule } from '../bookings/booking-read.module.js';
import { Module } from '@nestjs/common';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AccessModule } from '../access/access.module.js';
import { LocationModule } from '../location/location.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UserModule } from '../user/user.module.js';
import { StaffNotificationsController } from './controllers/staff-notifications.controller.js';
import { StaffNotificationRetentionCron } from './jobs/staff-notification-retention.cron.js';
import { StaffNotificationFeedService } from './services/staff-notification-feed.service.js';
import { StaffNoticeReader } from './services/staff-notice-reader.service.js';
import { StaffNotificationDeliveryService } from './services/staff-notification-delivery.service.js';
import { StaffNotificationQueueService } from './services/staff-notification-queue.service.js';
import { StaffNotificationSettingsService } from './services/staff-notification-settings.service.js';
import { StaffNotificationService } from './services/staff-notification.service.js';
import { StaffNotificationsSubscriber } from './subscribers/staff-notifications.subscriber.js';

/**
 * Staff notifications: domain events turned into the bell feed and emails by the definitions,
 * «Мои» settings, colleague-change folding, delivery. Nothing is exported: other modules publish
 * events.
 */
@Module({
  imports: [
    AccessModule,
    BookingReadModule,
    LocationModule,
    NotificationsModule,
    UserModule,
    JobQueueModule,
  ],
  controllers: [StaffNotificationsController],
  providers: [
    StaffNotificationsSubscriber,
    StaffNotificationService,
    StaffNotificationSettingsService,
    StaffNotificationFeedService,
    StaffNoticeReader,
    StaffNotificationDeliveryService,
    StaffNotificationQueueService,
    StaffNotificationRetentionCron,
  ],
})
export class StaffNotificationsModule {}
