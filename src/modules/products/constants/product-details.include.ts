import { Prisma } from '@prisma/client';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';

export const PRODUCT_DETAILS_INCLUDE = {
  category: true,
  imageFile: true,
  locations: { where: { location: ACTIVE_LOCATION_WHERE } },
  packagings: { orderBy: [{ name: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.ProductInclude;
