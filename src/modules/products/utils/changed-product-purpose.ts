import { Product } from '@prisma/client';
import { UpdateProductDto } from '../dto/update-product.dto.js';
import { ProductPurposeFlags } from '../interfaces/product-purpose-flags.interface.js';
import { resolveProductPurpose } from './resolve-product-purpose.js';

/** The new purpose flags, or null when the update leaves them unchanged. */
export function changedProductPurpose(
  old: Product,
  dto: UpdateProductDto,
): ProductPurposeFlags | null {
  const isForSale = dto.isForSale ?? old.isForSale;
  const isForInternalUse = dto.isForInternalUse ?? old.isForInternalUse;
  if (
    isForSale === old.isForSale &&
    isForInternalUse === old.isForInternalUse
  ) {
    return null;
  }
  return resolveProductPurpose(isForSale, isForInternalUse);
}
