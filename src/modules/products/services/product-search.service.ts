import { Injectable } from '@nestjs/common';
import { Prisma, ProductStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import {
  ACTIVE_BRAND_WHERE,
  ACTIVE_LOCATION_WHERE,
} from '../../../shared/database/active-business.where.js';
import { stableOrderBy } from '../../../shared/database/stable-order-by.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { LOCATION_PRODUCT_INCLUDE } from '../constants/location-product.include.js';
import { PRODUCT_DETAILS_INCLUDE } from '../constants/product-details.include.js';
import { LocationProductSearchRequestDto } from '../dto/location-product-search-request.dto.js';
import { ProductSearchRequestDto } from '../dto/product-search-request.dto.js';
import { ProductStatusCountsRequestDto } from '../dto/product-status-counts-request.dto.js';
import { ProductLocationSearchOrderBy } from '../enums/product-location-search-order-by.enum.js';
import { ProductPurpose } from '../enums/product-purpose.enum.js';
import { ProductSearchOrderBy } from '../enums/product-search-order-by.enum.js';
import { LocationProductView } from '../interfaces/location-product-view.interface.js';
import { ProductStatusCount } from '../interfaces/product-status-count.interface.js';
import { ProductWithDetails } from '../interfaces/product-with-details.interface.js';
import { productPurposeWhere } from '../utils/product-purpose.filter.js';

const PRODUCT_STATUSES = [ProductStatus.ACTIVE, ProductStatus.INACTIVE];

@Injectable()
export class ProductSearchService {
  constructor(private readonly db: DatabaseService) {}

  async search(
    brandId: string,
    dto: ProductSearchRequestDto,
  ): Promise<PaginatedResult<ProductWithDetails>> {
    const where = this.productWhere(brandId, dto);
    const direction = dto.orderDirection ?? OrderDirection.DESC;
    const args: Prisma.ProductFindManyArgs = {
      where,
      include: PRODUCT_DETAILS_INCLUDE,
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
      include: LOCATION_PRODUCT_INCLUDE,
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
}
