import { Module } from '@nestjs/common';
import { AccessDirectoryModule } from '../access/directory/access-directory.module.js';
import { BrandDirectoryModule } from '../brand/directory/brand-directory.module.js';
import { FilesModule } from '../files/files.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PlatformNotesModule } from '../platform-notes/platform-notes.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { UserDirectoryModule } from '../user/directory/user-directory.module.js';
import { UserModule } from '../user/user.module.js';
import { PlatformRequestsController } from './controllers/platform-requests.controller.js';
import { PublicFeedbackController } from './controllers/public-feedback.controller.js';
import { PublicSupportController } from './controllers/public-support.controller.js';
import { TelegramRequestsController } from './controllers/telegram-requests.controller.js';
import { PlatformRequestsService } from './services/platform-requests.service.js';
import { RequestDetailsService } from './services/request-details.service.js';
import { RequestIntakeService } from './services/request-intake.service.js';
import { RequestListService } from './services/request-list.service.js';
import { RequestPersonService } from './services/request-person.service.js';
import { RequestRepliesService } from './services/request-replies.service.js';
import { TelegramRequestsService } from './services/telegram-requests.service.js';

/** «Обращения»: questions, forms of the site and talks with the support bot (docs/platform-requests.md). */
@Module({
  imports: [
    AccessDirectoryModule,
    BrandDirectoryModule,
    FilesModule,
    NotificationsModule,
    PlatformNotesModule,
    TelegramModule,
    UserDirectoryModule,
    UserModule,
  ],
  controllers: [
    PublicSupportController,
    PublicFeedbackController,
    PlatformRequestsController,
    TelegramRequestsController,
  ],
  providers: [
    RequestPersonService,
    RequestIntakeService,
    RequestListService,
    RequestRepliesService,
    RequestDetailsService,
    PlatformRequestsService,
    TelegramRequestsService,
  ],
  exports: [PlatformRequestsService],
})
export class PlatformRequestsModule {}
