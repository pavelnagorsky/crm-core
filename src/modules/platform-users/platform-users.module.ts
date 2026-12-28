import { Module } from '@nestjs/common';
import { AccessDirectoryModule } from '../access/directory/access-directory.module.js';
import { BrandDirectoryModule } from '../brand/directory/brand-directory.module.js';
import { LocationDirectoryModule } from '../location/directory/location-directory.module.js';
import { OAuthDirectoryModule } from '../oauth-server/directory/oauth-directory.module.js';
import { TelegramDirectoryModule } from '../telegram/directory/telegram-directory.module.js';
import { PlatformUsersController } from './controllers/platform-users.controller.js';
import { PlatformUserQueries } from './queries/platform-user.queries.js';
import { PlatformRegistrationsService } from './services/platform-registrations.service.js';
import { PlatformUsersService } from './services/platform-users.service.js';

/** Account actions come from the global `AuthModule`. */
@Module({
  imports: [
    AccessDirectoryModule,
    BrandDirectoryModule,
    LocationDirectoryModule,
    OAuthDirectoryModule,
    TelegramDirectoryModule,
  ],
  controllers: [PlatformUsersController],
  providers: [
    PlatformRegistrationsService,
    PlatformUserQueries,
    PlatformUsersService,
  ],
  exports: [PlatformRegistrationsService, PlatformUsersService],
})
export class PlatformUsersModule {}
