import { Prisma } from '@prisma/client';

export const LOCATION_PRODUCT_REF_SELECT = {
  id: true,
  productId: true,
  retailPrice: true,
  product: {
    select: {
      name: true,
      sku: true,
      isForSale: true,
      category: { select: { name: true } },
    },
  },
} satisfies Prisma.ProductLocationSelect;
