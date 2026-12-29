import { NotFoundException } from '@nestjs/common';
import { Prisma, Product } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';

export async function lockProduct(
  brandId: string,
  productId: string,
): Promise<Product> {
  const tx = requireTransaction();
  const products = await tx.$queryRaw<Product[]>(Prisma.sql`
      SELECT * FROM "Product" WHERE id = ${productId} AND "brandId" = ${brandId} FOR UPDATE
    `);
  if (!products[0]) throw new NotFoundException('Product not found');
  return products[0];
}
