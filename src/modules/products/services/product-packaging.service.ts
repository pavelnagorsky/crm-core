import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductPackaging, ProductUnit } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { fitsDecimal } from '../../../shared/database/columns/fits-decimal.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { CreateProductPackagingDto } from '../dto/create-product-packaging.dto.js';
import {
  ProductPackagingCreated,
  ProductPackagingStatusChanged,
} from '../events/product.events.js';
import { ProductsService } from './products.service.js';

@Injectable()
export class ProductPackagingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly products: ProductsService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async create(
    brandId: string,
    productId: string,
    dto: CreateProductPackagingDto,
    actor: AuditActor,
  ): Promise<ProductPackaging> {
    try {
      const packaging = await this.db.$transaction(async (tx) => {
        const product = await this.products.resolveForPackagingCreation(
          brandId,
          productId,
          tx,
        );
        const factor = new Prisma.Decimal(dto.quantityInBaseUnit);
        if (
          !fitsDecimal(factor, 14, 3) ||
          factor.lte(0) ||
          (product.unit === ProductUnit.PIECE && !factor.isInteger())
        ) {
          throw new AppException(
            ErrorCode.PRODUCT_PACKAGING_FACTOR_INVALID,
            HttpStatus.BAD_REQUEST,
          );
        }
        const created = await tx.productPackaging.create({
          data: {
            productId,
            name: dto.name.trim(),
            quantityInBaseUnit: factor,
          },
        });
        await this.publish(
          tx,
          ProductPackagingCreated,
          { productId, packagingId: created.id },
          brandId,
          productId,
          created,
          actor,
          AuditEvent.PRODUCT_PACKAGING_CREATED,
        );
        return created;
      });
      return packaging;
    } catch (error) {
      if (
        (error as { code?: string } | null)?.code ===
        PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION
      ) {
        throw new AppException(
          ErrorCode.PRODUCT_PACKAGING_NAME_EXISTS,
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  async changeStatus(
    brandId: string,
    productId: string,
    packagingId: string,
    isActive: boolean,
    actor: AuditActor,
  ): Promise<ProductPackaging> {
    const packaging = await this.db.productPackaging.findFirst({
      where: {
        id: packagingId,
        productId,
        product: { brand: ACTIVE_BRAND_WHERE, brandId },
      },
    });
    if (!packaging) throw new NotFoundException('Product packaging not found');
    if (packaging.isActive === isActive) return packaging;
    return this.db.$transaction(async (tx) => {
      const updated = await tx.productPackaging.update({
        where: { id: packagingId },
        data: { isActive },
      });
      await this.publish(
        tx,
        ProductPackagingStatusChanged,
        { productId, packagingId, isActive },
        brandId,
        productId,
        updated,
        actor,
        AuditEvent.PRODUCT_PACKAGING_STATUS_CHANGED,
      );
      return updated;
    });
  }

  resolveForReceipt(
    brandId: string,
    packagingIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<ProductPackaging[]> {
    return (tx ?? this.db).productPackaging.findMany({
      where: {
        id: { in: [...new Set(packagingIds)] },
        isActive: true,
        product: { brand: ACTIVE_BRAND_WHERE, brandId },
      },
    });
  }

  private async publish<TData>(
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    brandId: string,
    productId: string,
    packaging: ProductPackaging,
    actor: AuditActor,
    eventType: AuditEvent,
  ): Promise<void> {
    await this.publisher.publish(tx, event, {
      brandId,
      locationId: null,
      actor,
      subject: { type: AuditEntity.PRODUCT, id: productId },
      data,
      audit: {
        entityType: AuditEntity.PRODUCT,
        entityId: productId,
        eventType,
        actionType:
          eventType === AuditEvent.PRODUCT_PACKAGING_CREATED
            ? AuditActionType.CREATE
            : AuditActionType.MODIFY,
        payload: {
          packagingId: packaging.id,
          name: packaging.name,
          quantityInBaseUnit: packaging.quantityInBaseUnit.toFixed(3),
          isActive: packaging.isActive,
        },
      },
    });
  }
}
