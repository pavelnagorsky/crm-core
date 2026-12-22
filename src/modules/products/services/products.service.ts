import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Product, ProductCategory, ProductStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import {
  ACTIVE_BRAND_WHERE,
  ACTIVE_LOCATION_WHERE,
} from '../../../shared/database/fragments/active-business.where.js';
import { LocationService } from '../../location/services/location.service.js';
import { BRAND_PRODUCT_CATALOG_CACHE } from '../cache/brand-product-catalog.cache.js';
import { LOCATION_PRODUCT_OFFERS_CACHE } from '../cache/location-product-offers.cache.js';
import { LOCATION_PRODUCT_INCLUDE } from '../constants/location-product.include.js';
import { LOCATION_PRODUCT_REF_SELECT } from '../constants/location-product-ref.select.js';
import { PRODUCT_DETAILS_INCLUDE } from '../constants/product-details.include.js';
import {
  PUBLIC_PRODUCT_CATEGORY_SELECT,
  PUBLIC_PRODUCT_OFFER_SELECT,
  PUBLIC_PRODUCT_SELECT,
} from '../constants/public-product.select.js';
import { BrandProductCatalog } from '../interfaces/brand-product-catalog.interface.js';
import { LocationProductRef } from '../interfaces/location-product-ref.interface.js';
import { LocationProductView } from '../interfaces/location-product-view.interface.js';
import { PricedLocationProduct } from '../interfaces/priced-location-product.interface.js';
import { ProductWithDetails } from '../interfaces/product-with-details.interface.js';
import { PublicCatalogProduct } from '../interfaces/public-catalog-product.interface.js';
import { SellableLocationProductView } from '../interfaces/sellable-location-product-view.interface.js';
import { lockProduct } from '../utils/lock-product.js';
import { toLocationProductRef } from '../utils/to-location-product-ref.js';

/** Read API of products for other modules and the public catalog. */
@Injectable()
export class ProductsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly cache: AppCacheService,
  ) {}

  async hasAny(brandId: string): Promise<boolean> {
    return (await this.db.product.count({ where: { brand: ACTIVE_BRAND_WHERE, brandId } })) > 0;
  }

  listCategories(brandId: string): Promise<ProductCategory[]> {
    return this.db.productCategory.findMany({
      where: { brand: ACTIVE_BRAND_WHERE, brandId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    });
  }

  async findByIdInBrand(
    brandId: string,
    productId: string,
  ): Promise<ProductWithDetails> {
    const product = await this.db.product.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, id: productId, brandId },
      include: PRODUCT_DETAILS_INCLUDE,
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  resolveForPackagingCreation(
    brandId: string,
    productId: string,
    tx: Prisma.TransactionClient,
  ): Promise<Product> {
    return lockProduct(brandId, productId, tx);
  }

  async listForPublicCatalog(
    locationId: string,
  ): Promise<PublicCatalogProduct[]> {
    const { brandId } = await this.locations.getBookingSettings(locationId);
    const [catalog, offers] = await Promise.all([
      this.cache.getOrLoad(BRAND_PRODUCT_CATALOG_CACHE, { brandId }, () =>
        this.loadBrandCatalog(brandId),
      ),
      this.cache.getOrLoad(
        LOCATION_PRODUCT_OFFERS_CACHE,
        { brandId, locationId },
        () => this.loadLocationOffers(locationId),
      ),
    ]);
    const byProduct = new Map(offers.map((offer) => [offer.productId, offer]));
    const categories = new Map(
      catalog.categories.map((category) => [category.id, category]),
    );
    return catalog.products.flatMap((product) => {
      const offer = byProduct.get(product.id);
      return offer?.retailPrice
        ? [
            {
              ...offer,
              retailPrice: offer.retailPrice,
              product: {
                ...product,
                category: product.categoryId
                  ? (categories.get(product.categoryId) ?? null)
                  : null,
              },
            },
          ]
        : [];
    });
  }

  private async loadBrandCatalog(
    brandId: string,
  ): Promise<BrandProductCatalog> {
    const [products, categories] = await Promise.all([
      this.db.product.findMany({
        where: {
          brandId,
          brand: ACTIVE_BRAND_WHERE,
          status: ProductStatus.ACTIVE,
          isForSale: true,
        },
        select: PUBLIC_PRODUCT_SELECT,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.db.productCategory.findMany({
        where: { brandId, brand: ACTIVE_BRAND_WHERE },
        select: PUBLIC_PRODUCT_CATEGORY_SELECT,
      }),
    ]);
    return { products, categories };
  }

  private loadLocationOffers(locationId: string) {
    return this.db.productLocation.findMany({
      where: {
        locationId,
        location: ACTIVE_LOCATION_WHERE,
        status: ProductStatus.ACTIVE,
        retailPrice: { not: null },
      },
      select: PUBLIC_PRODUCT_OFFER_SELECT,
    });
  }

  resolveForInventory(
    locationId: string,
    productIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<LocationProductView[]> {
    return (tx ?? this.db).productLocation.findMany({
      where: {
        locationId,
        productId: { in: productIds },
        trackInventory: true,
        location: ACTIVE_LOCATION_WHERE,
      },
      include: LOCATION_PRODUCT_INCLUDE,
      orderBy: { id: 'asc' },
    }) as Promise<LocationProductView[]>;
  }

  /**
   * Products the location sells, in any status: retail price set and the product is for
   * sale. Ordered by category (sortOrder, uncategorized last), then name.
   */
  async listPriced(
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<PricedLocationProduct[]> {
    const rows = await (tx ?? this.db).productLocation.findMany({
      where: {
        locationId,
        retailPrice: { not: null },
        product: { isForSale: true },
      },
      select: {
        id: true,
        productId: true,
        retailPrice: true,
        status: true,
        product: {
          select: {
            name: true,
            sku: true,
            barcode: true,
            unit: true,
            categoryId: true,
            category: { select: { name: true, sortOrder: true } },
          },
        },
      },
    });
    return rows
      .map((row) => ({
        productLocationId: row.id,
        productId: row.productId,
        retailPrice: row.retailPrice as Prisma.Decimal,
        status: row.status,
        name: row.product.name,
        sku: row.product.sku,
        barcode: row.product.barcode,
        unit: row.product.unit,
        categoryId: row.product.categoryId,
        categoryName: row.product.category?.name ?? null,
        categorySortOrder: row.product.category?.sortOrder ?? null,
      }))
      .sort(
        (a, b) =>
          (a.categorySortOrder ?? Number.MAX_SAFE_INTEGER) -
            (b.categorySortOrder ?? Number.MAX_SAFE_INTEGER) ||
          (a.categoryName ?? '').localeCompare(b.categoryName ?? '', 'ru') ||
          a.name.localeCompare(b.name, 'ru') ||
          a.productId.localeCompare(b.productId),
      );
  }

  /** Product rows of a location by product id (sold or not), for price change checks. */
  async findLocationRefs(
    locationId: string,
    productIds: readonly string[],
    tx?: Prisma.TransactionClient,
  ): Promise<LocationProductRef[]> {
    if (productIds.length === 0) return [];
    const rows = await (tx ?? this.db).productLocation.findMany({
      where: { locationId, productId: { in: [...productIds] } },
      select: LOCATION_PRODUCT_REF_SELECT,
    });
    return rows.map(toLocationProductRef);
  }

  /** Product rows by row id (sold or not); deleted rows are missing. */
  async findLocationRefsByIds(
    productLocationIds: readonly string[],
    tx?: Prisma.TransactionClient,
  ): Promise<LocationProductRef[]> {
    if (productLocationIds.length === 0) return [];
    const rows = await (tx ?? this.db).productLocation.findMany({
      where: { id: { in: [...productLocationIds] } },
      select: LOCATION_PRODUCT_REF_SELECT,
    });
    return rows.map(toLocationProductRef);
  }

  /**
   * Product rows by row id, locked (FOR UPDATE) in the transaction that writes their retail
   * prices (product price changes). Deleted rows are missing.
   */
  async lockLocationRefs(
    tx: Prisma.TransactionClient,
    productLocationIds: readonly string[],
  ): Promise<LocationProductRef[]> {
    if (productLocationIds.length === 0) return [];
    await tx.$queryRaw`
      SELECT "id" FROM "ProductLocation"
      WHERE "id" IN (${Prisma.join([...productLocationIds])})
      ORDER BY "id"
      FOR UPDATE`;
    return this.findLocationRefsByIds(productLocationIds, tx);
  }

  /**
   * Retail prices a product price change writes, in its transaction, as one statement (a
   * change can hold thousands of rows). The caller locked the rows (lockLocationRefs) and
   * invalidates locationProducts after the commit.
   */
  async setRetailPrices(
    tx: Prisma.TransactionClient,
    prices: readonly {
      productLocationId: string;
      retailPrice: Prisma.Decimal;
    }[],
  ): Promise<void> {
    if (prices.length === 0) return;
    const json = JSON.stringify(
      prices.map((price) => ({
        a: price.productLocationId,
        p: price.retailPrice.toFixed(2),
      })),
    );
    await tx.$executeRaw`UPDATE "ProductLocation" AS t SET "retailPrice" = v.p, "updatedAt" = now()
      FROM jsonb_to_recordset(${json}::jsonb) AS v(a text, p numeric) WHERE t."id" = v.a`;
  }

  /**
   * Brand products and product categories among these ids, for price rule targets: a
   * product must be for sale and have a row in the location.
   */
  async findRuleTargets(
    brandId: string,
    locationId: string,
    productIds: readonly string[],
    categoryIds: readonly string[],
  ): Promise<{
    products: { id: string; name: string }[];
    categories: { id: string; name: string }[];
  }> {
    const [products, categories] = await Promise.all([
      productIds.length === 0
        ? []
        : this.db.product.findMany({
            where: {
              brandId,
              id: { in: [...productIds] },
              isForSale: true,
              locations: { some: { locationId } },
            },
            select: { id: true, name: true },
          }),
      categoryIds.length === 0
        ? []
        : this.db.productCategory.findMany({
            where: { brandId, id: { in: [...categoryIds] } },
            select: { id: true, name: true },
          }),
    ]);
    return { products, categories };
  }

  /** Current names of brand products and product categories (deleted ones are missing). */
  async findNames(
    productIds: readonly string[],
    categoryIds: readonly string[],
  ): Promise<{
    products: { id: string; name: string }[];
    categories: { id: string; name: string }[];
  }> {
    const [products, categories] = await Promise.all([
      productIds.length === 0
        ? []
        : this.db.product.findMany({
            where: { id: { in: [...productIds] } },
            select: { id: true, name: true },
          }),
      categoryIds.length === 0
        ? []
        : this.db.productCategory.findMany({
            where: { id: { in: [...categoryIds] } },
            select: { id: true, name: true },
          }),
    ]);
    return { products, categories };
  }

  resolveForSale(
    locationId: string,
    productIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<SellableLocationProductView[]> {
    return (tx ?? this.db).productLocation.findMany({
      where: {
        locationId,
        productId: { in: productIds },
        status: ProductStatus.ACTIVE,
        retailPrice: { not: null },
        location: ACTIVE_LOCATION_WHERE,
        product: { status: ProductStatus.ACTIVE, isForSale: true },
      },
      include: LOCATION_PRODUCT_INCLUDE,
      orderBy: { id: 'asc' },
    }) as Promise<SellableLocationProductView[]>;
  }
}
