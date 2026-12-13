import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../../shared/cache/app-cache.module.js';
import { LocationModule } from '../../location/location.module.js';
import { ServiceCategoriesModule } from '../categories/service-categories.module.js';
import { ServiceCatalogController } from './controllers/service-catalog.controller.js';
import { ServiceCatalogItemFactory } from './factories/service-catalog-item.factory.js';
import { ServiceCatalogFacade } from './service-catalog.facade.js';
import { ServiceBundleReadService } from './services/service-bundle-read.service.js';
import { ServicePriceCatalogReadService } from './services/service-price-catalog-read.service.js';
import { ServiceCatalogReadService } from './services/service-catalog-read.service.js';
import { ServiceIntervalReadService } from './services/service-interval-read.service.js';
import { ServiceReadService } from './services/service-read.service.js';

@Module({
  imports: [AppCacheModule, LocationModule, ServiceCategoriesModule],
  controllers: [ServiceCatalogController],
  providers: [
    ServiceCatalogFacade,
    ServiceCatalogReadService,
    ServiceIntervalReadService,
    ServiceReadService,
    ServiceBundleReadService,
    ServicePriceCatalogReadService,
    ServiceCatalogItemFactory,
  ],
  exports: [ServiceCatalogFacade],
})
export class ServiceCatalogModule {}
