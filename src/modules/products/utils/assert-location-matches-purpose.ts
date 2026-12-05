import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { UpsertProductLocationDto } from '../dto/upsert-product-location.dto.js';
import { ProductPurposeFlags } from '../interfaces/product-purpose-flags.interface.js';

export function assertLocationMatchesPurpose(
  product: ProductPurposeFlags,
  dto: UpsertProductLocationDto,
): void {
  if (product.isForSale && dto.retailPrice == null) {
    throw new AppException(
      ErrorCode.PRODUCT_RETAIL_PRICE_REQUIRED,
      HttpStatus.BAD_REQUEST,
    );
  }
  if (product.isForInternalUse && !dto.trackInventory) {
    throw new AppException(
      ErrorCode.PRODUCT_INTERNAL_USE_REQUIRES_INVENTORY,
      HttpStatus.BAD_REQUEST,
    );
  }
}
