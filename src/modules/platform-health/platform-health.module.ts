import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AiAllowanceModule } from '../ai-allowance/ai-allowance.module.js';
import { AssistantChatModule } from '../assistant-chat/assistant-chat.module.js';
import { BookingDirectoryModule } from '../bookings/directory/booking-directory.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PhoneCodeDirectoryModule } from '../phone-verification/directory/phone-code-directory.module.js';
import { GrafanaClient } from './clients/grafana.client.js';
import { PlatformHealthController } from './controllers/platform-health.controller.js';
import { HealthSourcesService } from './services/health-sources.service.js';
import { PlatformHealthService } from './services/platform-health.service.js';

/** «Состояние системы» of the admin panel (crm-frontend docs/admin-panel-tech-plan.md, 4.9). Owns no tables. */
@Module({
  imports: [
    AppCacheModule,
    JobQueueModule,
    AiAllowanceModule,
    AssistantChatModule,
    BookingDirectoryModule,
    ClientNotificationsModule,
    NotificationsModule,
    PhoneCodeDirectoryModule,
  ],
  controllers: [PlatformHealthController],
  providers: [GrafanaClient, HealthSourcesService, PlatformHealthService],
})
export class PlatformHealthModule {}
