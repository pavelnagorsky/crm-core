import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { LocationService } from '../../location/services/location.service.js';
import { ImportedProductLine } from '../interfaces/imported-product-line.interface.js';
import { ProductImportLine } from '../interfaces/product-import-line.interface.js';
import { ProductImportRef } from '../interfaces/product-import-ref.interface.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';

const BATCH = 1000;

function batches<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += BATCH)
    result.push(items.slice(start, start + BATCH));
  return result;
}

/** Reads and bulk writes of the product catalog for the product import. */
@Injectable()
export class ProductImportStore {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly cache: AppCacheService,
  ) {}

  /** One import of a brand at a time; cards cannot change until the import ends. */
  async lock(
    brandId: string,
    locationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (!(await this.locations.acquireActiveOperationLock(locationId, tx)))
      throw new NotFoundException('Location not found');
    await AdvisoryLock.xact(tx, 'product-import', brandId);
    await tx.$executeRaw`
      SELECT 1 FROM "Product" WHERE "brandId" = ${brandId} ORDER BY "id" FOR UPDATE
    `;
  }

  async listProducts(
    brandId: string,
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ProductImportRef[]> {
    const rows = await (tx ?? this.db).product.findMany({
      where: { brandId },
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        unit: true,
        status: true,
        isForSale: true,
        isForInternalUse: true,
        category: { select: { name: true } },
        locations: { where: { locationId }, select: { id: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(({ category, locations, ...row }) => ({
      ...row,
      categoryName: category?.name ?? null,
      inLocation: locations.length > 0,
    }));
  }

  listCategories(
    brandId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{ id: string; name: string }[]> {
    return (tx ?? this.db).productCategory.findMany({
      where: { brandId },
      select: { id: true, name: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async write(
    brandId: string,
    locationId: string,
    lines: readonly ProductImportLine[],
    tx: Prisma.TransactionClient,
  ): Promise<ImportedProductLine[]> {
    const created = lines.filter((line) => line.isNew);
    const categories = await this.ensureCategories(
      brandId,
      created.flatMap(({ categoryName }) => categoryName ?? []),
      tx,
    );
    for (const batch of batches(created))
      await tx.product.createMany({
        data: batch.map((line) => ({
          id: line.id,
          brandId,
          categoryId:
            line.categoryName === null
              ? null
              : categories.get(line.categoryName),
          name: line.name,
          description: line.description,
          sku: line.sku,
          barcode: line.barcode,
          unit: line.unit,
          isForSale: line.isForSale,
          isForInternalUse: line.isForInternalUse,
        })),
      });
    const imported = lines.map((line) => ({
      ...line,
      productLocationId: randomUUID(),
    }));
    for (const batch of batches(imported))
      await tx.productLocation.createMany({
        data: batch.map((line) => ({
          id: line.productLocationId,
          productId: line.id,
          locationId,
          retailPrice: line.retailPrice,
          status: ProductStatus.ACTIVE,
          trackInventory: true,
          reorderLevel: line.reorderLevel,
        })),
      });
    return imported;
  }

  async afterCommit(brandId: string, locationId: string): Promise<void> {
    await this.cache.invalidate(CacheDependency.brandProducts(brandId));
    await this.cache.invalidate(CacheDependency.locationProducts(locationId));
  }

  private async ensureCategories(
    brandId: string,
    names: readonly string[],
    tx: Prisma.TransactionClient,
  ): Promise<Map<string, string>> {
    const existing = await this.listCategories(brandId, tx);
    const ids = new Map(existing.map(({ id, name }) => [name, id]));
    const added = [...new Set(names)]
      .filter((name) => !ids.has(name))
      .map((name) => ({ id: randomUUID(), brandId, name }));
    await tx.productCategory.createMany({ data: added });
    for (const { id, name } of added) ids.set(name, id);
    return ids;
  }
}
