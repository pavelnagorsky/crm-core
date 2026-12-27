import { Module } from '@nestjs/common';
import { BillingDirectoryModule } from '../billing/directory/billing-directory.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PlatformActivityModule } from '../platform-activity/platform-activity.module.js';
import { PlatformBusinessesModule } from '../platform-businesses/platform-businesses.module.js';
import { PlatformNotesModule } from '../platform-notes/platform-notes.module.js';
import { PlatformRequestsModule } from '../platform-requests/platform-requests.module.js';
import { PlatformUsersModule } from '../platform-users/platform-users.module.js';
import { UserDirectoryModule } from '../user/directory/user-directory.module.js';
import { PlatformOverviewController } from './controllers/platform-overview.controller.js';
import { AttentionSignalsService } from './services/attention-signals.service.js';
import { AttentionService } from './services/attention.service.js';
import { LastContactsService } from './services/last-contacts.service.js';
import { PlatformKpisService } from './services/platform-kpis.service.js';
import { PlatformOverviewService } from './services/platform-overview.service.js';

/** «Обзор» of the admin panel (crm-frontend docs/admin-panel-tech-plan.md, 4.7). Owns `PlatformSnooze`. */
@Module({
  imports: [
    BillingDirectoryModule,
    NotificationsModule,
    PlatformActivityModule,
    PlatformBusinessesModule,
    PlatformNotesModule,
    PlatformRequestsModule,
    PlatformUsersModule,
    UserDirectoryModule,
  ],
  controllers: [PlatformOverviewController],
  providers: [
    AttentionService,
    AttentionSignalsService,
    LastContactsService,
    PlatformKpisService,
    PlatformOverviewService,
  ],
})
export class PlatformOverviewModule {}
