import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AccessDirectoryModule } from '../access/directory/access-directory.module.js';
import { BillingDirectoryModule } from '../billing/directory/billing-directory.module.js';
import { BrandDirectoryModule } from '../brand/directory/brand-directory.module.js';
import { LocationSetupModule } from '../location-setup/location-setup.module.js';
import { LocationDirectoryModule } from '../location/directory/location-directory.module.js';
import { PlatformActivityModule } from '../platform-activity/platform-activity.module.js';
import { StaffDirectoryModule } from '../staff/directory/staff-directory.module.js';
import { UserDirectoryModule } from '../user/directory/user-directory.module.js';
import { PlatformBusinessesController } from './controllers/platform-businesses.controller.js';
import { PlatformBusinessProfilesService } from './services/platform-business-profiles.service.js';
import { PlatformBusinessRowsService } from './services/platform-business-rows.service.js';
import { PlatformBusinessesService } from './services/platform-businesses.service.js';
import { NotRenewingResetSubscriber } from './subscribers/not-renewing-reset.subscriber.js';

/** Businesses in the admin panel (crm-frontend docs/admin-panel-tech-plan.md, 4.4). Owns `PlatformBusinessProfile`. */
@Module({
  imports: [
    AccessModule,
    AccessDirectoryModule,
    BillingDirectoryModule,
    BrandDirectoryModule,
    LocationDirectoryModule,
    LocationSetupModule,
    PlatformActivityModule,
    StaffDirectoryModule,
    UserDirectoryModule,
  ],
  controllers: [PlatformBusinessesController],
  providers: [
    NotRenewingResetSubscriber,
    PlatformBusinessProfilesService,
    PlatformBusinessRowsService,
    PlatformBusinessesService,
  ],
  exports: [PlatformBusinessRowsService],
})
export class PlatformBusinessesModule {}
