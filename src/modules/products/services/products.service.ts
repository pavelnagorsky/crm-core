import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  Product,
  ProductCategory,
  ProductLocation,
  ProductStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import {
  ACTIVE_BRAND_WHERE,
  ACTIVE_LOCATION_WHERE,
} from '../../../shared/database/active-business.where.js';
import { PrismaErrorCode } from '../../../shared/database/prisma-error-codes.js';
import { stableOrderBy } from '../../../shared/database/stable-order-by.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { QuantityUtils } from '../../../shared/quantity/quantity.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { BRAND_PRODUCT_CATALOG_CACHE } from '../cache/brand-product-catalog.cache.js';
import { LOCATION_PRODUCT_OFFERS_CACHE } from '../cache/location-product-offers.cache.js';
import {
  PUBLIC_PRODUCT_CATEGORY_SELECT,
  PUBLIC_PRODUCT_OFFER_SELECT,
  PUBLIC_PRODUCT_SELECT,
} from '../constants/public-product.select.js';
import { CreateProductCategoryDto } from '../dto/create-product-category.dto.js';
import { CreateProductDto } from '../dto/create-product.dto.js';
import { LocationProductSearchRequestDto } from '../dto/location-product-search-request.dto.js';
import { ProductSearchRequestDto } from '../dto/product-search-request.dto.js';
import { ProductStatusCountsRequestDto } from '../dto/product-status-counts-request.dto.js';
import { UpdateProductCategoryDto } from '../dto/update-product-category.dto.js';
import { UpdateProductDto } from '../dto/update-product.dto.js';
import { UpsertProductLocationDto } from '../dto/upsert-product-location.dto.js';
import {
  ProductCategoryCreated,
  ProductCategoryDeleted,
  ProductCategoryUpdated,
  ProductCreated,
  ProductDeleted,
  ProductLocationUpdated,
  ProductStatusChanged,
  ProductUpdated,
} from '../events/product.events.js';
import { ProductLocationSearchOrderBy } from '../enums/product-location-search-order-by.enum.js';
import { ProductPurpose } from '../enums/product-purpose.enum.js';
import { ProductSearchOrderBy } from '../enums/product-search-order-by.enum.js';
import { BrandProductCatalog } from '../interfaces/brand-product-catalog.interface.js';
import { LocationProductRef } from '../interfaces/location-product-ref.interface.js';
import { LocationProductView } from '../interfaces/location-product-view.interface.js';
import { PricedLocationProduct } from '../interfaces/priced-location-product.interface.js';
import { ProductPurposeFlags } from '../interfaces/product-purpose-flags.interface.js';
import { ProductStatusCount } from '../interfaces/product-status-count.interface.js';
import { ProductWithDetails } from '../interfaces/product-with-details.interface.js';
import { PublicCatalogProduct } from '../interfaces/public-catalog-product.interface.js';
import { SellableLocationProductView } from '../interfaces/sellable-location-product-view.interface.js';
import { productPurposeWhere } from '../utils/product-purpose.filter.js';

const productDetailsInclude = {
  category: true,
  imageFile: true,
  locations: { where: { location: ACTIVE_LOCATION_WHERE } },
  packagings: { orderBy: [{ name: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.ProductInclude;

const locationProductInclude = {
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

const PRODUCT_STATUSES = [ProductStatus.ACTIVE, ProductStatus.INACTIVE];

const LOCATION_PRODUCT_REF_SELECT = {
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

function toLocationProductRef(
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

@Injectable()
export class ProductsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly cache: AppCacheService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async createCategory(
    brandId: string,
    dto: CreateProductCategoryDto,
    actor: AuditActor,
  ): Promise<ProductCategory> {
    try {
      const category = await this.db.$transaction(async (tx) => {
        const created = await tx.productCategory.create({
          data: {
            brandId,
            name: dto.name.trim(),
            description: this.optionalText(dto.description),
            sortOrder: dto.sortOrder ?? 0,
          },
        });
        await this.publishAudit(
          tx,
          ProductCategoryCreated,
          { categoryId: created.id },
          brandId,
          null,
          created.id,
          AuditEvent.PRODUCT_CATEGORY_CREATED,
          AuditActionType.CREATE,
          actor,
          {
            name: created.name,
            description: created.description,
          },
        );
        return created;
      });
      await this.cache.invalidate(CacheDependency.brandProducts(brandId));
      return category;
    } catch (error: any) {
      this.rethrowUnique(error, ErrorCode.PRODUCT_CATEGORY_NAME_EXISTS);
      throw error;
    }
  }

  listCategories(brandId: string): Promise<ProductCategory[]> {
    return this.db.productCategory.findMany({
      where: { brand: ACTIVE_BRAND_WHERE, brandId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    });
  }

  async updateCategory(
    brandId: string,
    categoryId: string,
    dto: UpdateProductCategoryDto,
    actor: AuditActor,
  ): Promise<ProductCategory> {
    const old = await this.findCategory(brandId, categoryId);
    try {
      const category = await this.db.$transaction(async (tx) => {
        const updated = await tx.productCategory.update({
          where: { id: categoryId },
          data: {
            name: dto.name?.trim(),
            description:
              dto.description !== undefined
                ? this.optionalText(dto.description)
                : undefined,
            sortOrder: dto.sortOrder,
          },
        });
        await this.publishChanges(
          tx,
          ProductCategoryUpdated,
          { categoryId },
          brandId,
          null,
          updated.id,
          AuditEvent.PRODUCT_CATEGORY_UPDATED,
          actor,
          old,
          updated,
          ['name', 'description', 'sortOrder'],
        );
        return updated;
      });
      await this.cache.invalidate(CacheDependency.brandProducts(brandId));
      return category;
    } catch (error: any) {
      this.rethrowUnique(error, ErrorCode.PRODUCT_CATEGORY_NAME_EXISTS);
      throw error;
    }
  }

  async deleteCategory(
    brandId: string,
    categoryId: string,
    actor: AuditActor,
  ): Promise<void> {
    const category = await this.findCategory(brandId, categoryId);
    await this.db.$transaction(async (tx) => {
      await tx.productCategory.delete({ where: { id: categoryId } });
      await this.publishAudit(
        tx,
        ProductCategoryDeleted,
        { categoryId },
        brandId,
        null,
        category.id,
        AuditEvent.PRODUCT_CATEGORY_DELETED,
        AuditActionType.DELETE,
        actor,
        {
          name: category.name,
        },
      );
    });
    await this.cache.invalidate(CacheDependency.brandProducts(brandId));
  }

  async create(
    brandId: string,
    dto: CreateProductDto,
    actor: AuditActor,
  ): Promise<Product> {
    await this.assertCategory(brandId, dto.categoryId);
    const purpose = this.purpose(
      dto.isForSale ?? true,
      dto.isForInternalUse ?? false,
    );
    try {
      const product = await this.db.$transaction(async (tx) => {
        const created = await tx.product.create({
          data: {
            brandId,
            categoryId: dto.categoryId ?? null,
            imageFileId: dto.imageFileId ?? null,
            name: dto.name.trim(),
            description: this.optionalText(dto.description),
            sku: this.optionalCode(dto.sku),
            barcode: this.optionalCode(dto.barcode),
            unit: dto.unit,
            status: dto.status,
            ...purpose,
          },
        });
        await this.publishAudit(
          tx,
          ProductCreated,
          { productId: created.id },
          brandId,
          null,
          created.id,
          AuditEvent.PRODUCT_CREATED,
          AuditActionType.CREATE,
          actor,
          {
            name: created.name,
            sku: created.sku,
            barcode: created.barcode,
            unit: created.unit,
            isForSale: created.isForSale,
            isForInternalUse: created.isForInternalUse,
          },
        );
        return created;
      });
      await this.cache.invalidate(CacheDependency.brandProducts(brandId));
      return product;
    } catch (error: any) {
      this.rethrowProductUnique(error);
      throw error;
    }
  }

  async update(
    brandId: string,
    productId: string,
    dto: UpdateProductDto,
    actor: AuditActor,
  ): Promise<Product> {
    const old = await this.findProductForMutation(brandId, productId);
    await this.assertCategory(brandId, dto.categoryId);
    const purposeRequested =
      dto.isForSale != null || dto.isForInternalUse != null;
    try {
      const product = await this.db.$transaction(async (tx) => {
        const current =
          dto.unit != null || purposeRequested
            ? await this.lockProduct(brandId, productId, tx)
            : old;
        const purpose = purposeRequested
          ? this.changedPurpose(current, dto)
          : null;
        if (purpose?.isForInternalUse && !current.isForInternalUse) {
          await this.assertTrackedAtEveryLocation(productId, tx);
        }
        if (dto.unit != null) {
          const used = await tx.product.count({
            where: {
              brand: ACTIVE_BRAND_WHERE,
              id: productId,
              unit: { not: dto.unit },
              OR: [{ locations: { some: {} } }, { packagings: { some: {} } }],
            },
          });
          if (used > 0)
            throw new AppException(
              ErrorCode.PRODUCT_UNIT_IMMUTABLE,
              HttpStatus.CONFLICT,
            );
        }
        const updated = await tx.product.update({
          where: { id: productId },
          data: {
            name: dto.name?.trim(),
            description:
              dto.description !== undefined
                ? this.optionalText(dto.description)
                : undefined,
            categoryId:
              dto.categoryId !== undefined
                ? (dto.categoryId ?? null)
                : undefined,
            imageFileId:
              dto.imageFileId !== undefined
                ? (dto.imageFileId ?? null)
                : undefined,
            sku: dto.sku !== undefined ? this.optionalCode(dto.sku) : undefined,
            barcode:
              dto.barcode !== undefined
                ? this.optionalCode(dto.barcode)
                : undefined,
            unit: dto.unit,
            ...purpose,
          },
        });
        await this.publishChanges(
          tx,
          ProductUpdated,
          { productId },
          brandId,
          null,
          updated.id,
          AuditEvent.PRODUCT_UPDATED,
          actor,
          old,
          updated,
          [
            'name',
            'description',
            'categoryId',
            'imageFileId',
            'sku',
            'barcode',
            'unit',
            'isForSale',
            'isForInternalUse',
          ],
        );
        return updated;
      });
      await this.cache.invalidate(CacheDependency.brandProducts(brandId));
      return product;
    } catch (error: any) {
      this.rethrowProductUnique(error);
      throw error;
    }
  }

  async changeStatus(
    brandId: string,
    productId: string,
    status: ProductStatus,
    actor: AuditActor,
  ): Promise<Product> {
    const product = await this.findProductForMutation(brandId, productId);
    if (product.status === status) {
      throw new AppException(
        ErrorCode.PRODUCT_STATUS_ALREADY_SET,
        HttpStatus.CONFLICT,
      );
    }
    const updated = await this.db.$transaction(async (tx) => {
      const saved = await tx.product.update({
        where: { id: productId },
        data: { status },
      });
      await this.publishChanges(
        tx,
        ProductStatusChanged,
        { productId, status },
        brandId,
        null,
        productId,
        AuditEvent.PRODUCT_UPDATED,
        actor,
        product,
        { ...product, status },
        ['status'],
      );
      return saved;
    });
    await this.cache.invalidate(CacheDependency.brandProducts(brandId));
    return updated;
  }

  async delete(
    brandId: string,
    productId: string,
    actor: AuditActor,
  ): Promise<void> {
    const product = await this.findProductForMutation(brandId, productId);
    try {
      await this.db.$transaction(async (tx) => {
        await tx.product.delete({ where: { id: productId } });
        await this.publishAudit(
          tx,
          ProductDeleted,
          { productId },
          brandId,
          null,
          productId,
          AuditEvent.PRODUCT_DELETED,
          AuditActionType.DELETE,
          actor,
          {
            name: product.name,
          },
        );
      });
    } catch (error: any) {
      if (error?.code === PrismaErrorCode.FOREIGN_KEY_VIOLATION) {
        throw new AppException(ErrorCode.PRODUCT_IN_USE, HttpStatus.CONFLICT);
      }
      throw error;
    }
    await this.cache.invalidate(CacheDependency.brandProducts(brandId));
  }

  async upsertLocation(
    locationId: string,
    productId: string,
    dto: UpsertProductLocationDto,
    actor: AuditActor,
  ): Promise<ProductLocation> {
    const location = await this.locations.findById(locationId);
    await this.findProductForMutation(location.brandId, productId);
    const row = await this.db.$transaction(async (tx) => {
      // Locked so a concurrent purpose change cannot slip between the check and the write.
      const product = await this.lockProduct(location.brandId, productId, tx);
      const old = await tx.productLocation.findUnique({
        where: {
          location: ACTIVE_LOCATION_WHERE,
          productId_locationId: { productId, locationId },
        },
      });
      if (old?.trackInventory && !dto.trackInventory) {
        throw new AppException(
          ErrorCode.PRODUCT_INVENTORY_TRACKING_IMMUTABLE,
          HttpStatus.CONFLICT,
        );
      }
      this.assertLocationMatchesPurpose(product, dto);
      const values = {
        retailPrice: dto.retailPrice,
        status: dto.status,
        trackInventory: dto.trackInventory,
        reorderLevel: dto.reorderLevel ?? '0.000',
      };
      const row = await tx.productLocation.upsert({
        where: { productId_locationId: { productId, locationId } },
        create: { productId, locationId, ...values },
        update: values,
      });
      await this.publishAudit(
        tx,
        ProductLocationUpdated,
        { productId, locationId },
        product.brandId,
        locationId,
        productId,
        AuditEvent.PRODUCT_LOCATION_UPDATED,
        AuditActionType.MODIFY,
        actor,
        {
          productName: product.name,
          currency: location.currency,
          changes: this.changes(old, row, [
            'retailPrice',
            'status',
            'trackInventory',
            'reorderLevel',
          ]),
        },
      );
      return row;
    });
    await this.cache.invalidate(CacheDependency.locationProducts(locationId));
    return row;
  }

  async findByIdInBrand(
    brandId: string,
    productId: string,
  ): Promise<ProductWithDetails> {
    const product = await this.db.product.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, id: productId, brandId },
      include: productDetailsInclude,
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  resolveForPackagingCreation(
    brandId: string,
    productId: string,
    tx: Prisma.TransactionClient,
  ): Promise<Product> {
    return this.lockProduct(brandId, productId, tx);
  }

  private async lockProduct(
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

  private async findProductForMutation(
    brandId: string,
    productId: string,
  ): Promise<Product> {
    const product = await this.db.product.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, id: productId, brandId },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async search(
    brandId: string,
    dto: ProductSearchRequestDto,
  ): Promise<PaginatedResult<ProductWithDetails>> {
    const where = this.productWhere(brandId, dto);
    const direction = dto.orderDirection ?? OrderDirection.DESC;
    const args: Prisma.ProductFindManyArgs = {
      where,
      include: productDetailsInclude,
      orderBy: stableOrderBy(
        { [dto.orderBy ?? ProductSearchOrderBy.CREATED_AT]: direction },
        direction,
      ),
    };
    if (!dto.isExport) {
      args.skip = (dto.page - 1) * dto.pageSize;
      args.take = dto.pageSize;
    }
    const [items, totalItems] = await this.db.$transaction([
      this.db.product.findMany(args),
      this.db.product.count({ where }),
    ]);
    return { items: items as ProductWithDetails[], totalItems };
  }

  async getStatusCounts(
    brandId: string,
    dto: ProductStatusCountsRequestDto,
  ): Promise<ProductStatusCount[]> {
    const rows = await this.db.product.groupBy({
      by: ['status'],
      where: this.productWhere(brandId, dto),
      _count: { _all: true },
    });
    const byStatus = new Map(rows.map((row) => [row.status, row._count._all]));
    return PRODUCT_STATUSES.map((status) => ({
      status,
      count: byStatus.get(status) ?? 0,
    }));
  }

  async searchLocation(
    locationId: string,
    dto: LocationProductSearchRequestDto,
  ): Promise<PaginatedResult<LocationProductView>> {
    const where: Prisma.ProductLocationWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
    };
    const product = productPurposeWhere(dto.purpose);
    const search = dto.search?.trim();
    if (search) {
      product.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (dto.categoryId) product.categoryId = dto.categoryId;
    if (Object.keys(product).length > 0) where.product = product;
    // At a location "for sale" means it can be sold there, so a price is required too.
    if (dto.purpose === ProductPurpose.SALE) where.retailPrice = { not: null };
    if (dto.status) where.status = dto.status;
    if (dto.trackInventory !== undefined) {
      where.trackInventory = dto.trackInventory;
    }
    if (dto.productIds?.length) where.productId = { in: dto.productIds };
    const direction = dto.orderDirection ?? OrderDirection.DESC;
    const orderBy = this.locationOrder(
      dto.orderBy ?? ProductLocationSearchOrderBy.UPDATED_AT,
      direction,
    );
    const args: Prisma.ProductLocationFindManyArgs = {
      where,
      include: locationProductInclude,
      orderBy,
    };
    if (!dto.isExport) {
      args.skip = (dto.page - 1) * dto.pageSize;
      args.take = dto.pageSize;
    }
    const [items, totalItems] = await this.db.$transaction([
      this.db.productLocation.findMany(args),
      this.db.productLocation.count({ where }),
    ]);
    return { items: items as LocationProductView[], totalItems };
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
      include: locationProductInclude,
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
      include: locationProductInclude,
      orderBy: { id: 'asc' },
    }) as Promise<SellableLocationProductView[]>;
  }

  private productWhere(
    brandId: string,
    filter: {
      search?: string;
      categoryId?: string;
      status?: ProductStatus;
      purpose?: ProductPurpose;
    },
  ): Prisma.ProductWhereInput {
    const where: Prisma.ProductWhereInput = {
      brand: ACTIVE_BRAND_WHERE,
      brandId,
      ...productPurposeWhere(filter.purpose),
    };
    const search = filter.search?.trim();
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (filter.categoryId) where.categoryId = filter.categoryId;
    if (filter.status) where.status = filter.status;
    return where;
  }

  private locationOrder(
    field: ProductLocationSearchOrderBy,
    direction: OrderDirection,
  ): Prisma.ProductLocationOrderByWithRelationInput[] {
    const primary: Prisma.ProductLocationOrderByWithRelationInput =
      field === ProductLocationSearchOrderBy.NAME
        ? { product: { name: direction } }
        : field === ProductLocationSearchOrderBy.RETAIL_PRICE
          ? { retailPrice: { sort: direction, nulls: 'last' } }
          : { [field]: direction };
    return [primary, { id: direction }];
  }

  private async findCategory(
    brandId: string,
    categoryId: string,
  ): Promise<ProductCategory> {
    const category = await this.db.productCategory.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, id: categoryId, brandId },
    });
    if (!category) throw new NotFoundException('Product category not found');
    return category;
  }

  private async assertCategory(
    brandId: string,
    categoryId: string | null | undefined,
  ): Promise<void> {
    if (categoryId) await this.findCategory(brandId, categoryId);
  }

  private purpose(
    isForSale: boolean,
    isForInternalUse: boolean,
  ): ProductPurposeFlags {
    if (!isForSale && !isForInternalUse) {
      throw new AppException(
        ErrorCode.PRODUCT_PURPOSE_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    }
    return { isForSale, isForInternalUse };
  }

  /** The new purpose flags, or null when the update leaves them unchanged. */
  private changedPurpose(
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
    return this.purpose(isForSale, isForInternalUse);
  }

  private assertLocationMatchesPurpose(
    product: ProductPurposeFlags,
    dto: UpsertProductLocationDto,
  ): void {
    if (product.isForSale && dto.retailPrice == null) {
      throw new AppException(
        ErrorCode.PRODUCT_RETAIL_PRICE_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (product.isForInternalUse && !dto.trackInventory) {
      throw new AppException(
        ErrorCode.PRODUCT_INTERNAL_USE_REQUIRES_INVENTORY,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * Internal use is recorded by write-offs, which need stock tracking. Tracking is not
   * switched on implicitly: it cannot be turned off again and would start from zero stock.
   */
  private async assertTrackedAtEveryLocation(
    productId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const untracked = await tx.productLocation.findMany({
      where: {
        productId,
        trackInventory: false,
        location: ACTIVE_LOCATION_WHERE,
      },
      select: { location: { select: { id: true, name: true } } },
    });
    if (untracked.length > 0) {
      throw new AppException(
        ErrorCode.PRODUCT_INTERNAL_USE_REQUIRES_INVENTORY,
        HttpStatus.CONFLICT,
        { locations: untracked.map(({ location }) => location) },
      );
    }
  }

  private rethrowProductUnique(error: any): void {
    if (error?.code !== PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION) return;
    const target = String(error?.meta?.target ?? '');
    throw new AppException(
      target.includes('barcode')
        ? ErrorCode.PRODUCT_BARCODE_EXISTS
        : ErrorCode.PRODUCT_SKU_EXISTS,
      HttpStatus.CONFLICT,
    );
  }

  private rethrowUnique(
    error: any,
    code: (typeof ErrorCode)[keyof typeof ErrorCode],
  ): void {
    if (error?.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION) {
      throw new AppException(code, HttpStatus.CONFLICT);
    }
  }

  private optionalText(value: string | null | undefined): string | null {
    return value?.trim() || null;
  }

  private optionalCode(value: string | null | undefined): string | null {
    return value?.trim().toUpperCase() || null;
  }

  private changes(
    oldValue: Record<string, unknown> | null,
    newValue: Record<string, unknown>,
    fields: string[],
  ): Array<{ field: string; from: unknown; to: unknown }> {
    return fields.flatMap((field) => {
      const from = oldValue?.[field] ?? null;
      const to = newValue[field] ?? null;
      return String(from) === String(to)
        ? []
        : [
            {
              field,
              from: this.auditValue(field, from),
              to: this.auditValue(field, to),
            },
          ];
    });
  }

  private auditValue(field: string, value: unknown): unknown {
    if (value == null) return null;
    if (field === 'retailPrice') {
      return MoneyUtils.format(value as Prisma.Decimal);
    }
    if (field === 'reorderLevel') {
      return QuantityUtils.format(value as Prisma.Decimal);
    }
    return value;
  }

  /** Publishes the event with a MODIFY audit entry of the changed fields; nothing changed, nothing published. */
  private async publishChanges<TData>(
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    brandId: string,
    locationId: string | null,
    entityId: string,
    eventType: AuditEvent,
    actor: AuditActor,
    oldValue: Record<string, unknown>,
    newValue: Record<string, unknown>,
    fields: string[],
  ): Promise<void> {
    const changes = this.changes(oldValue, newValue, fields);
    if (changes.length === 0) return;
    await this.publishAudit(
      tx,
      event,
      data,
      brandId,
      locationId,
      entityId,
      eventType,
      AuditActionType.MODIFY,
      actor,
      { changes },
    );
  }

  private async publishAudit<TData>(
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    brandId: string,
    locationId: string | null,
    entityId: string,
    eventType: AuditEvent,
    actionType: AuditActionType,
    actor: AuditActor,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.publisher.publish(tx, event, {
      brandId,
      locationId,
      actor,
      subject: { type: AuditEntity.PRODUCT, id: entityId },
      data,
      audit: {
        entityType: AuditEntity.PRODUCT,
        entityId,
        eventType,
        actionType,
        payload,
      },
    });
  }
}
