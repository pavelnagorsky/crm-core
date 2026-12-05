import { Module } from '@nestjs/common';
import { AdminFeedbackController } from './controllers/admin-feedback.controller.js';
import { PublicFeedbackController } from './controllers/public-feedback.controller.js';
import { PlatformAdminGuard } from '../auth/guards/platform-admin.guard.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { FeedbackService } from './services/feedback.service.js';

@Module({
  imports: [NotificationsModule],
  controllers: [PublicFeedbackController, AdminFeedbackController],
  providers: [FeedbackService, PlatformAdminGuard],
})
export class FeedbackModule {}
