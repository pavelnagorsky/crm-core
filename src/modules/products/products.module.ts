import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { LocationModule } from '../location/location.module.js';
import { ProductPackagingController } from './controllers/product-packaging.controller.js';
import { ProductsController } from './controllers/products.controller.js';
import { ProductImportStore } from './services/product-import-store.service.js';
import { ProductPackagingService } from './services/product-packaging.service.js';
import { ProductsService } from './services/products.service.js';

@Module({
  imports: [AppCacheModule, LocationModule],
  controllers: [ProductsController, ProductPackagingController],
  providers: [ProductsService, ProductPackagingService, ProductImportStore],
  exports: [ProductsService, ProductPackagingService, ProductImportStore],
})
export class ProductsModule {}
