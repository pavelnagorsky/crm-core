import { ProductStatus } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of the brand product catalog. Subject: `PRODUCT` (a product, or a category by its id). */

export const ProductCreated = defineDomainEvent<{ productId: string }>(
  'product.created',
);

/** Fields of the product changed. */
export const ProductUpdated = defineDomainEvent<{ productId: string }>(
  'product.updated',
);

export const ProductStatusChanged = defineDomainEvent<{
  productId: string;
  status: ProductStatus;
}>('product.status-changed');

export const ProductDeleted = defineDomainEvent<{ productId: string }>(
  'product.deleted',
);

/** Retail price, status, tracking or reorder level of the product at one location. */
export const ProductLocationUpdated = defineDomainEvent<{
  productId: string;
  locationId: string;
}>('product.location-updated');

export const ProductCategoryCreated = defineDomainEvent<{ categoryId: string }>(
  'product-category.created',
);

export const ProductCategoryUpdated = defineDomainEvent<{ categoryId: string }>(
  'product-category.updated',
);

export const ProductCategoryDeleted = defineDomainEvent<{ categoryId: string }>(
  'product-category.deleted',
);

export const ProductPackagingCreated = defineDomainEvent<{
  productId: string;
  packagingId: string;
}>('product-packaging.created');

export const ProductPackagingStatusChanged = defineDomainEvent<{
  productId: string;
  packagingId: string;
  isActive: boolean;
}>('product-packaging.status-changed');
