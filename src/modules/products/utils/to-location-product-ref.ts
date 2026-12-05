import { Prisma } from '@prisma/client';
import { LOCATION_PRODUCT_REF_SELECT } from '../constants/location-product-ref.select.js';
import { LocationProductRef } from '../interfaces/location-product-ref.interface.js';

export function toLocationProductRef(
  row: Prisma.ProductLocationGetPayload<{
    select: typeof LOCATION_PRODUCT_REF_SELECT;
  }>,
): LocationProductRef {
  return {
    productLocationId: row.id,
    productId: row.productId,
    name: row.product.name,
    sku: row.product.sku,
    categoryName: row.product.category?.name ?? null,
    retailPrice: row.retailPrice,
    isForSale: row.product.isForSale,
  };
}
