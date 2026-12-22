import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Product, ProductLocation, ProductStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import {
  ACTIVE_BRAND_WHERE,
  ACTIVE_LOCATION_WHERE,
} from '../../../shared/database/fragments/active-business.where.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { CreateProductDto } from '../dto/create-product.dto.js';
import { UpdateProductDto } from '../dto/update-product.dto.js';
import { UpsertProductLocationDto } from '../dto/upsert-product-location.dto.js';
import {
  ProductCreated,
  ProductDeleted,
  ProductLocationUpdated,
  ProductStatusChanged,
  ProductUpdated,
} from '../events/product.events.js';
import { assertLocationMatchesPurpose } from '../utils/assert-location-matches-purpose.js';
import { changedProductPurpose } from '../utils/changed-product-purpose.js';
import { lockProduct } from '../utils/lock-product.js';
import { optionalCode } from '../utils/optional-code.js';
import { optionalText } from '../utils/optional-text.js';
import { productAuditChanges } from '../utils/product-audit-changes.js';
import { resolveProductPurpose } from '../utils/resolve-product-purpose.js';
import { rethrowProductUnique } from '../utils/rethrow-product-unique.js';
import { ProductAuditService } from './product-audit.service.js';
import { ProductCategoriesService } from './product-categories.service.js';

@Injectable()
export class ProductCatalogService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly cache: AppCacheService,
    private readonly audit: ProductAuditService,
    private readonly categories: ProductCategoriesService,
  ) {}

  async create(
    brandId: string,
    dto: CreateProductDto,
    actor: AuditActor,
  ): Promise<Product> {
    await this.categories.assertExists(brandId, dto.categoryId);
    const purpose = resolveProductPurpose(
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
            description: optionalText(dto.description),
            sku: optionalCode(dto.sku),
            barcode: optionalCode(dto.barcode),
            unit: dto.unit,
            status: dto.status,
            ...purpose,
          },
        });
        await this.audit.publishAudit(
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
      rethrowProductUnique(error);
      throw error;
    }
  }

  async update(
    brandId: string,
    productId: string,
    dto: UpdateProductDto,
    actor: AuditActor,
  ): Promise<Product> {
    const old = await this.findForMutation(brandId, productId);
    await this.categories.assertExists(brandId, dto.categoryId);
    const purposeRequested =
      dto.isForSale != null || dto.isForInternalUse != null;
    try {
      const product = await this.db.$transaction(async (tx) => {
        const current =
          dto.unit != null || purposeRequested
            ? await lockProduct(brandId, productId, tx)
            : old;
        const purpose = purposeRequested
          ? changedProductPurpose(current, dto)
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
                ? optionalText(dto.description)
                : undefined,
            categoryId:
              dto.categoryId !== undefined
                ? (dto.categoryId ?? null)
                : undefined,
            imageFileId:
              dto.imageFileId !== undefined
                ? (dto.imageFileId ?? null)
                : undefined,
            sku: dto.sku !== undefined ? optionalCode(dto.sku) : undefined,
            barcode:
              dto.barcode !== undefined ? optionalCode(dto.barcode) : undefined,
            unit: dto.unit,
            ...purpose,
          },
        });
        await this.audit.publishChanges(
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
      rethrowProductUnique(error);
      throw error;
    }
  }

  async changeStatus(
    brandId: string,
    productId: string,
    status: ProductStatus,
    actor: AuditActor,
  ): Promise<Product> {
    const product = await this.findForMutation(brandId, productId);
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
      await this.audit.publishChanges(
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
    const product = await this.findForMutation(brandId, productId);
    try {
      await this.db.$transaction(async (tx) => {
        await tx.product.delete({ where: { id: productId } });
        await this.audit.publishAudit(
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
    await this.findForMutation(location.brandId, productId);
    const row = await this.db.$transaction(async (tx) => {
      // Locked so a concurrent purpose change cannot slip between the check and the write.
      const product = await lockProduct(location.brandId, productId, tx);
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
      assertLocationMatchesPurpose(product, dto);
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
      await this.audit.publishAudit(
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
          changes: productAuditChanges(old, row, [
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

  private async findForMutation(
    brandId: string,
    productId: string,
  ): Promise<Product> {
    const product = await this.db.product.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, id: productId, brandId },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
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
}
