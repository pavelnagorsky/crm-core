import { Prisma } from '@prisma/client';

export const LOCATION_PRODUCT_INCLUDE = {
  product: {
    include: {
      category: true,
      imageFile: true,
      packagings: {
        where: { isActive: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      },
    },
  },
} satisfies Prisma.ProductLocationInclude;
