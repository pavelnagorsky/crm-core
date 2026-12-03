import { Module } from '@nestjs/common';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AccessModule } from '../access/access.module.js';
import { LocationModule } from '../location/location.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UserModule } from '../user/user.module.js';
import { StaffNotificationsController } from './controllers/staff-notifications.controller.js';
import { StaffNotificationsCron } from './jobs/staff-notifications.cron.js';
import { StaffNotificationFeedService } from './services/staff-notification-feed.service.js';
import { StaffNoticeReader } from './services/staff-notice-reader.service.js';
import { StaffNotificationDeliveryService } from './services/staff-notification-delivery.service.js';
import { StaffNotificationQueueService } from './services/staff-notification-queue.service.js';
import { StaffNotificationSettingsService } from './services/staff-notification-settings.service.js';
import { StaffNotificationService } from './services/staff-notification.service.js';
import { StaffNotificationsFacade } from './staff-notifications.facade.js';

/** Staff notifications: the bell feed, «Мои» settings, colleague-change folding, delivery and email. */
@Module({
  imports: [
    AccessModule,
    LocationModule,
    NotificationsModule,
    UserModule,
    JobQueueModule,
  ],
  controllers: [StaffNotificationsController],
  providers: [
    StaffNotificationsFacade,
    StaffNotificationService,
    StaffNotificationSettingsService,
    StaffNotificationFeedService,
    StaffNoticeReader,
    StaffNotificationDeliveryService,
    StaffNotificationQueueService,
    StaffNotificationsCron,
  ],
  exports: [StaffNotificationsFacade],
})
export class StaffNotificationsModule {}
