import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ProductPurposeFlags } from '../interfaces/product-purpose-flags.interface.js';

export function resolveProductPurpose(
  isForSale: boolean,
  isForInternalUse: boolean,
): ProductPurposeFlags {
  if (!isForSale && !isForInternalUse) {
    throw new AppException(
      ErrorCode.PRODUCT_PURPOSE_REQUIRED,
      HttpStatus.BAD_REQUEST,
    );
  }
  return { isForSale, isForInternalUse };
}
