import { NotFoundException } from '@nestjs/common';
import { Prisma, Product } from '@prisma/client';

export async function lockProduct(
  brandId: string,
  productId: string,
  tx: Prisma.TransactionClient,
): Promise<Product> {
  const products = await tx.$queryRaw<Product[]>(Prisma.sql`
      SELECT * FROM "Product" WHERE id = ${productId} AND "brandId" = ${brandId} FOR UPDATE
    `);
  if (!products[0]) throw new NotFoundException('Product not found');
  return products[0];
}
