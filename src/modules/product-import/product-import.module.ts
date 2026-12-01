import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { LocationModule } from '../location/location.module.js';
import { ProductsModule } from '../products/products.module.js';
import { ProductImportController } from './controllers/product-import.controller.js';
import { ProductImportSheetService } from './services/product-import-sheet.service.js';
import { ProductImportService } from './services/product-import.service.js';

@Module({
  imports: [LocationModule, ProductsModule, InventoryModule],
  controllers: [ProductImportController],
  providers: [ProductImportService, ProductImportSheetService],
})
export class ProductImportModule {}
