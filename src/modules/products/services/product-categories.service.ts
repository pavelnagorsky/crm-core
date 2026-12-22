import { Injectable, NotFoundException } from '@nestjs/common';
import { ProductCategory } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { ACTIVE_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { CreateProductCategoryDto } from '../dto/create-product-category.dto.js';
import { UpdateProductCategoryDto } from '../dto/update-product-category.dto.js';
import {
  ProductCategoryCreated,
  ProductCategoryDeleted,
  ProductCategoryUpdated,
} from '../events/product.events.js';
import { optionalText } from '../utils/optional-text.js';
import { rethrowUnique } from '../utils/rethrow-unique.js';
import { ProductAuditService } from './product-audit.service.js';

@Injectable()
export class ProductCategoriesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cache: AppCacheService,
    private readonly audit: ProductAuditService,
  ) {}

  async create(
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
            description: optionalText(dto.description),
            sortOrder: dto.sortOrder ?? 0,
          },
        });
        await this.audit.publishAudit(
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
      rethrowUnique(error, ErrorCode.PRODUCT_CATEGORY_NAME_EXISTS);
      throw error;
    }
  }

  async update(
    brandId: string,
    categoryId: string,
    dto: UpdateProductCategoryDto,
    actor: AuditActor,
  ): Promise<ProductCategory> {
    const old = await this.findById(brandId, categoryId);
    try {
      const category = await this.db.$transaction(async (tx) => {
        const updated = await tx.productCategory.update({
          where: { id: categoryId },
          data: {
            name: dto.name?.trim(),
            description:
              dto.description !== undefined
                ? optionalText(dto.description)
                : undefined,
            sortOrder: dto.sortOrder,
          },
        });
        await this.audit.publishChanges(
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
      rethrowUnique(error, ErrorCode.PRODUCT_CATEGORY_NAME_EXISTS);
      throw error;
    }
  }

  async delete(
    brandId: string,
    categoryId: string,
    actor: AuditActor,
  ): Promise<void> {
    const category = await this.findById(brandId, categoryId);
    await this.db.$transaction(async (tx) => {
      await tx.productCategory.delete({ where: { id: categoryId } });
      await this.audit.publishAudit(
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

  async findById(
    brandId: string,
    categoryId: string,
  ): Promise<ProductCategory> {
    const category = await this.db.productCategory.findFirst({
      where: { brand: ACTIVE_BRAND_WHERE, id: categoryId, brandId },
    });
    if (!category) throw new NotFoundException('Product category not found');
    return category;
  }

  async assertExists(
    brandId: string,
    categoryId: string | null | undefined,
  ): Promise<void> {
    if (categoryId) await this.findById(brandId, categoryId);
  }
}
