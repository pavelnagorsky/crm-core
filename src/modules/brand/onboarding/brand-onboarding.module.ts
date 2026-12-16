import { Module } from '@nestjs/common';
import { AccessModule } from '../../access/access.module.js';
import { LocationModule } from '../../location/location.module.js';
import { ServiceCategoriesModule } from '../../services/categories/service-categories.module.js';
import { ServiceWriteModule } from '../../services/service-write/service-write.module.js';
import { StaffModule } from '../../staff/staff.module.js';
import { BrandModule } from '../brand.module.js';
import { BrandOnboardingService } from './services/brand-onboarding.service.js';

@Module({
  imports: [
    AccessModule,
    BrandModule,
    LocationModule,
    ServiceCategoriesModule,
    ServiceWriteModule,
    StaffModule,
  ],
  providers: [BrandOnboardingService],
  exports: [BrandOnboardingService],
})
export class BrandOnboardingModule {}
