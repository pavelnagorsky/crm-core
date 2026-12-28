import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  InventoryBalance,
  InventoryDocument,
  InventoryDocumentStatus,
  InventoryDocumentType,
  InventoryMovement,
  InventoryMovementSourceType,
  InventoryMovementType,
  BrandCounterKind,
  Prisma,
  ProductUnit,
} from '@prisma/client';
import { actionNow } from '../../../shared/time/action-clock.js';
import { StockShortfallLine } from '../interfaces/stock-shortfall-line.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BrandCounterService } from '../../brand/counters/brand-counter.service.js';
import { AuditPayload } from '../../audit/interfaces/audit-payload.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import {
  InventoryDocumentCreated,
  InventoryDocumentPosted,
  InventoryDocumentUpdated,
  InventoryDocumentVoided,
  InventoryTransferReceiptVoided,
  InventoryTransferReceived,
} from '../events/inventory.events.js';
import { LocationService } from '../../location/services/location.service.js';
import { ProductsService } from '../../products/services/products.service.js';
import { InventoryDocumentItemCalculator } from '../calculators/inventory-document-item.calculator.js';
import { InventoryValuationCalculator } from '../calculators/inventory-valuation.calculator.js';
import { documentInclude } from '../constants/inventory-document.include.js';
import { CreateInventoryDocumentDto } from '../dto/create-inventory-document.dto.js';
import { UpdateInventoryDocumentDto } from '../dto/update-inventory-document.dto.js';
import { InventoryDocumentTargetStatus } from '../enums/inventory-document-target-status.enum.js';
import { InventoryDocumentTransition } from '../interfaces/inventory-document-transition.interface.js';
import { InventoryDocumentWithItems } from '../interfaces/inventory-document-with-items.interface.js';
import { InventoryBalanceLockService } from './inventory-balance-lock.service.js';
import { InventoryDocumentDraftService } from './inventory-document-draft.service.js';
import { InventoryDocumentMovementService } from './inventory-document-movement.service.js';
import { InventoryLowStockService } from './inventory-low-stock.service.js';
import { inventoryDocumentAudit } from '../utils/inventory-document-audit.js';
import { auditSnapshotChanges } from '../../audit/utils/audit-snapshot.js';

@Injectable()
export class InventoryDocumentService {
  constructor(
    private readonly db: DatabaseService,
    private readonly products: ProductsService,
    private readonly drafts: InventoryDocumentDraftService,
    private readonly locations: LocationService,
    private readonly publisher: DomainEventPublisher,
    private readonly compute: InventoryValuationCalculator,
    private readonly balanceLocks: InventoryBalanceLockService,
    private readonly movements: InventoryDocumentMovementService,
    private readonly lowStock: InventoryLowStockService,
    private readonly counters: BrandCounterService,
    private readonly itemCompute: InventoryDocumentItemCalculator,
  ) {}
  async createDocument(
    locationId: string,
    dto: CreateInventoryDocumentDto,
    actor: AuditActor,
  ): Promise<InventoryDocument> {
    const location = await this.locations.findById(locationId);
    const draft = await this.drafts.prepare(locationId, location.brandId, dto);
    return this.inTransaction(async (tx) => {
      const made = dto.idempotencyKey
        ? await this.findByKey(tx, locationId, dto.idempotencyKey)
        : null;
      if (made) return made;
      // Posting at once: the balances come before the brand counter (lock order 8, then 9).
      if (dto.post)
        await this.lockBalances(tx, {
          type: dto.type,
          destinationLocationId: dto.destinationLocationId ?? null,
          items: draft.items,
        });
      const number = await this.counters.nextForLocation(
        tx,
        locationId,
        BrandCounterKind.INVENTORY_DOCUMENT,
      );
      const document = await tx.inventoryDocument.create({
        data: {
          locationId,
          number,
          destinationLocationId: dto.destinationLocationId ?? null,
          supplierId: draft.supplierId,
          type: dto.type,
          occurredAt: new Date(dto.occurredAt),
          createdAt: actionNow(),
          idempotencyKey: dto.idempotencyKey ?? null,
          reference: this.text(dto.reference),
          supplierName: draft.supplierName,
          reason: this.text(dto.reason),
          note: this.text(dto.note),
          createdById: actor.id ?? null,
          createdByName: actor.name,
          items: { create: draft.items },
        },
        include: documentInclude,
      });
      await this.publish(
        tx,
        InventoryDocumentCreated,
        {
          documentId: document.id,
          number: document.number,
          type: document.type,
        },
        location.brandId,
        locationId,
        document.id,
        AuditEvent.INVENTORY_DOCUMENT_CREATED,
        AuditActionType.CREATE,
        actor,
        {
          number: document.number,
          type: document.type,
          itemCount: dto.items.length,
          snapshot: inventoryDocumentAudit(document),
        },
      );
      return dto.post
        ? this.postDraft(tx, document, location.brandId, actor)
        : document;
    });
  }

  /** The document an earlier request with this key made; the key is locked until commit. */
  private async findByKey(
    tx: Prisma.TransactionClient,
    locationId: string,
    idempotencyKey: string,
  ): Promise<InventoryDocumentWithItems | null> {
    await AdvisoryLock.xact(tx, 'inventory-document', `${locationId}:${idempotencyKey}`);
    return tx.inventoryDocument.findUnique({
      where: { locationId_idempotencyKey: { locationId, idempotencyKey } },
      include: documentInclude,
    });
  }

  async updateDocument(
    expected: InventoryDocument,
    dto: UpdateInventoryDocumentDto,
    actor: AuditActor,
  ): Promise<InventoryDocument> {
    const { locationId, id: documentId } = expected;
    const location = await this.locations.findById(locationId);
    return this.inTransaction(async (tx) => {
      await this.lockDocument(tx, documentId);
      const old = await this.findDocumentInTransaction(
        tx,
        locationId,
        documentId,
      );
      this.assertCurrentDocument(old, expected);
      this.assertOpen(old.status);
      const draft = await this.drafts.prepare(
        locationId,
        location.brandId,
        dto,
        old.items,
        tx,
      );
      await tx.inventoryDocumentItem.deleteMany({ where: { documentId } });
      const document = await tx.inventoryDocument.update({
        where: { id: documentId },
        data: {
          destinationLocationId: dto.destinationLocationId ?? null,
          supplierId: draft.supplierId,
          type: dto.type,
          occurredAt: new Date(dto.occurredAt),
          reference: this.text(dto.reference),
          supplierName: draft.supplierName,
          reason: this.text(dto.reason),
          note: this.text(dto.note),
          items: { create: draft.items },
        },
        include: documentInclude,
      });
      const changes = auditSnapshotChanges(
        inventoryDocumentAudit(old),
        inventoryDocumentAudit(document),
      );
      await this.publish(
        tx,
        InventoryDocumentUpdated,
        { documentId: document.id, type: document.type },
        location.brandId,
        locationId,
        document.id,
        AuditEvent.INVENTORY_DOCUMENT_UPDATED,
        AuditActionType.MODIFY,
        actor,
        { type: document.type, itemCount: dto.items.length, changes },
      );
      return dto.post
        ? this.postDraft(tx, document, location.brandId, actor)
        : document;
    });
  }

  async changeDocumentStatus(
    expected: InventoryDocument,
    status: InventoryDocumentTargetStatus,
    actor: AuditActor,
  ): Promise<InventoryDocumentWithItems> {
    const location = await this.locations.findById(expected.locationId);
    const transition =
      status === InventoryDocumentTargetStatus.POSTED
        ? await this.postDocument(expected, location.brandId, actor)
        : await this.voidDocument(expected, location.brandId, actor);
    return transition.document;
  }

  /**
   * In the transaction of a post or void: the event of the document and, for a transfer, the
   * event of the destination location, each with its journal entry.
   */
  private async publishTransition(
    tx: Prisma.TransactionClient,
    brandId: string,
    document: InventoryDocumentWithItems,
    posted: boolean,
    actor: AuditActor,
  ): Promise<void> {
    const { locationId, destinationLocationId } = document;
    const eventType = posted
      ? AuditEvent.INVENTORY_DOCUMENT_POSTED
      : AuditEvent.INVENTORY_DOCUMENT_VOIDED;
    const snapshot = inventoryDocumentAudit(document);
    await this.publish(
      tx,
      posted ? InventoryDocumentPosted : InventoryDocumentVoided,
        {
          documentId: document.id,
          number: document.number,
          type: document.type,
          destinationLocationId,
        },
      brandId,
      locationId,
      document.id,
      eventType,
      AuditActionType.ACTION,
      actor,
      {
        number: document.number,
        type: document.type,
        status: document.status,
        snapshot,
        sourceLocationId: locationId,
        destinationLocationId,
      },
    );
    if (!destinationLocationId || destinationLocationId === locationId) return;
    await this.publish(
      tx,
      posted ? InventoryTransferReceived : InventoryTransferReceiptVoided,
      { documentId: document.id, sourceLocationId: locationId },
      brandId,
      destinationLocationId,
      document.id,
      eventType,
      AuditActionType.ACTION,
      actor,
      {
        number: document.number,
        type: document.type,
        status: document.status,
        sourceLocationId: locationId,
        destinationLocationId,
        transferDirection: 'IN',
        snapshot,
      },
    );
  }

  private async postDocument(
    expected: InventoryDocument,
    brandId: string,
    actor: AuditActor,
  ): Promise<InventoryDocumentTransition> {
    const { locationId, id: documentId } = expected;
    return this.inTransaction(async (tx) => {
      await this.lockDocument(tx, documentId);
      const document = await this.findDocumentInTransaction(
        tx,
        locationId,
        documentId,
      );
      this.assertCurrentDocument(document, expected);
      await this.assertDocumentBusinessesActive(document, tx);
      if (document.status === InventoryDocumentStatus.POSTED) {
        return { document, changed: false };
      }
      this.assertOpen(document.status);
      return {
        document: await this.postInTransaction(tx, document, brandId, actor),
        changed: true,
      };
    });
  }

  /** An open document just saved in this transaction (its row is locked by it), posted at once. */
  private async postDraft(
    tx: Prisma.TransactionClient,
    saved: InventoryDocumentWithItems,
    brandId: string,
    actor: AuditActor,
  ): Promise<InventoryDocumentWithItems> {
    await this.lockDocument(tx, saved.id);
    await this.assertDocumentBusinessesActive(saved, tx);
    return this.postInTransaction(tx, saved, brandId, actor);
  }

  /**
   * The one body of posting: the document row is locked and open, the locations are checked.
   * Locks the balances, applies the movements and marks the document posted, with its events.
   * An adjustment by count takes its difference here, from the stock under the lock.
   */
  private async postInTransaction(
    tx: Prisma.TransactionClient,
    document: InventoryDocumentWithItems,
    brandId: string,
    actor: AuditActor,
  ): Promise<InventoryDocumentWithItems> {
    const { balances, destinationByProduct } = await this.lockBalances(
      tx,
      document,
    );
    const stockBefore = this.lowStock.stockBefore(balances);
    let moved = 0;
    let counted = 0;

    for (const saved of document.items) {
      const source = balances.get(saved.productLocationId)!;
      if (document.type === InventoryDocumentType.TRANSFER) {
        const destination = destinationByProduct.get(saved.productId)!;
        const unitCost = source.averageUnitCost;
        const outgoing = await this.movements.applyDocumentMovement(
          tx,
          source,
          saved,
          document,
          saved.quantity.neg(),
          unitCost,
          InventoryMovementType.TRANSFER_OUT,
        );
        await this.movements.applyDocumentMovement(
          tx,
          balances.get(destination.id)!,
          saved,
          document,
          saved.quantity,
          unitCost,
          InventoryMovementType.TRANSFER_IN,
          outgoing.totalCost.neg(),
        );
        continue;
      }
      let item = saved;
      if (saved.countedQuantity != null) {
        counted += 1;
        item = await tx.inventoryDocumentItem.update({
          where: { id: saved.id },
          data: this.itemCompute.settleCounted(
            saved.countedQuantity,
            source.quantityOnHand,
            saved.unitCost,
            source.averageUnitCost,
          ),
        });
        if (item.quantity.isZero()) continue;
      }
      moved += 1;
      const delta = this.compute.documentDelta(document.type, item.quantity);
      const unitCost = this.movementUnitCost(
        document.type,
        item.unitCost,
        source,
        delta,
      );
      await this.movements.applyDocumentMovement(
        tx,
        source,
        item,
        document,
        delta,
        unitCost,
        this.movementType(document.type),
        delta.gt(0) ? (item.totalCost ?? undefined) : undefined,
      );
    }
    if (counted > 0 && moved === 0 && counted === document.items.length) {
      throw new AppException(
        ErrorCode.INVENTORY_ADJUSTMENT_NO_CHANGES,
        HttpStatus.CONFLICT,
      );
    }
    await this.lowStock.announceDrops(tx, stockBefore, balances);
    const posted = await tx.inventoryDocument.update({
      where: { id: document.id },
      data: {
        status: InventoryDocumentStatus.POSTED,
        postedAt: actionNow(),
        postedById: actor.id ?? null,
        postedByName: actor.name,
      },
      include: documentInclude,
    });
    await this.publishTransition(tx, brandId, posted, true, actor);
    return posted;
  }

  /** Locks the balances of the lines and, for a transfer, of the destination (lock order 8). */
  private async lockBalances(
    tx: Prisma.TransactionClient,
    document: {
      type: InventoryDocumentType;
      destinationLocationId: string | null;
      items: readonly { productLocationId: string; productId: string }[];
    },
  ) {
    const destinationRows =
      document.type === InventoryDocumentType.TRANSFER
        ? await this.resolveTransferDestination(document, tx)
        : [];
    const balances = await this.balanceLocks.lock(tx, [
      ...document.items.map((item) => item.productLocationId),
      ...destinationRows.map((row) => row.id),
    ]);
    return {
      balances,
      destinationByProduct: new Map(
        destinationRows.map((row) => [row.productId, row]),
      ),
    };
  }

  private async voidDocument(
    expected: InventoryDocument,
    brandId: string,
    actor: AuditActor,
  ): Promise<InventoryDocumentTransition> {
    const { locationId, id: documentId } = expected;
    return this.inTransaction(async (tx) => {
      await this.lockDocument(tx, documentId);
      const document = await this.findDocumentInTransaction(
        tx,
        locationId,
        documentId,
      );
      this.assertCurrentDocument(document, expected);
      await this.assertDocumentBusinessesActive(document, tx);
      if (document.status === InventoryDocumentStatus.VOIDED) {
        return { document, changed: false };
      }
      if (document.status === InventoryDocumentStatus.OPEN) {
        const voided = await tx.inventoryDocument.update({
          where: { id: documentId },
          data: {
            status: InventoryDocumentStatus.VOIDED,
            voidedAt: actionNow(),
            voidedById: actor.id ?? null,
            voidedByName: actor.name,
          },
          include: documentInclude,
        });
        await this.publishTransition(tx, brandId, voided, false, actor);
        return { document: voided, changed: true };
      }
      const movements = await tx.inventoryMovement.findMany({
        where: {
          location: ACTIVE_LOCATION_WHERE,
          documentId,
          reversedMovementId: null,
        },
        orderBy: { sequence: 'desc' },
      });
      const balances = await this.balanceLocks.lock(
        tx,
        movements.map((movement) => movement.productLocationId),
      );
      const stockBefore = this.lowStock.stockBefore(balances);
      this.assertVoidKeepsStock(document, movements, balances);
      const checked = new Set<string>();
      for (const movement of movements) {
        if (checked.has(movement.productLocationId)) continue;
        checked.add(movement.productLocationId);
        const balance = balances.get(movement.productLocationId)!;
        const latest = await tx.inventoryMovement.findFirst({
          where: {
            location: ACTIVE_LOCATION_WHERE,
            productLocationId: movement.productLocationId,
          },
          orderBy: { sequence: 'desc' },
        });
        if (
          latest?.id !== movement.id ||
          !balance.quantityOnHand.equals(movement.quantityAfter) ||
          !balance.averageUnitCost.equals(movement.averageUnitCostAfter) ||
          !balance.stockValue.equals(movement.stockValueAfter)
        ) {
          throw new AppException(
            ErrorCode.INVENTORY_REVERSAL_NOT_ALLOWED,
            HttpStatus.CONFLICT,
          );
        }
      }
      for (const movement of movements) {
        const balance = balances.get(movement.productLocationId)!;
        const delta = movement.quantityBefore.minus(balance.quantityOnHand);
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: {
            quantityOnHand: movement.quantityBefore,
            averageUnitCost: movement.averageUnitCostBefore,
            stockValue: movement.stockValueBefore,
          },
        });
        await tx.inventoryMovement.create({
          data: {
            locationId: movement.locationId,
            productLocationId: movement.productLocationId,
            documentId,
            documentItemId: movement.documentItemId,
            sourceType: InventoryMovementSourceType.INVENTORY_DOCUMENT,
            sourceId: documentId,
            sourceLocationId: document.locationId,
            type: InventoryMovementType.REVERSAL,
            productId: movement.productId,
            productName: movement.productName,
            productSku: movement.productSku,
            quantityDelta: delta,
            quantityBefore: balance.quantityOnHand,
            quantityAfter: movement.quantityBefore,
            averageUnitCostBefore: balance.averageUnitCost,
            averageUnitCostAfter: movement.averageUnitCostBefore,
            stockValueBefore: balance.stockValue,
            stockValueAfter: movement.stockValueBefore,
            unitCost: movement.unitCost,
            totalCost: movement.totalCost.neg(),
            occurredAt: actionNow(),
            idempotencyKey: `${documentId}:void:${movement.id}`,
            reversedMovementId: movement.id,
          },
        });
        balance.quantityOnHand = movement.quantityBefore;
        balance.averageUnitCost = movement.averageUnitCostBefore;
        balance.stockValue = movement.stockValueBefore;
      }
      await this.lowStock.announceDrops(tx, stockBefore, balances);
      const voided = await tx.inventoryDocument.update({
        where: { id: documentId },
        data: {
          status: InventoryDocumentStatus.VOIDED,
          voidedAt: actionNow(),
          voidedById: actor.id ?? null,
          voidedByName: actor.name,
        },
        include: documentInclude,
      });
      await this.publishTransition(tx, brandId, voided, false, actor);
      return { document: voided, changed: true };
    });
  }

  /**
   * Stock never goes below 0: 409 INVENTORY_VOID_STOCK_BELOW_ZERO { lines } when the stock
   * left is less than the document brought in. Checked before INVENTORY_REVERSAL_NOT_ALLOWED.
   */
  private assertVoidKeepsStock(
    document: InventoryDocumentWithItems,
    movements: readonly InventoryMovement[],
    balances: ReadonlyMap<string, InventoryBalance>,
  ): void {
    const after = new Map<string, Prisma.Decimal>();
    for (const movement of movements) {
      const current =
        after.get(movement.productLocationId) ??
        balances.get(movement.productLocationId)!.quantityOnHand;
      after.set(
        movement.productLocationId,
        current.minus(movement.quantityDelta),
      );
    }
    const lines: StockShortfallLine[] = [];
    for (const [productLocationId, quantity] of after) {
      if (quantity.gte(0)) continue;
      const movement = movements.find(
        (row) => row.productLocationId === productLocationId,
      )!;
      const item = document.items.find(
        (row) => row.id === movement.documentItemId,
      );
      lines.push({
        productId: movement.productId,
        productName: movement.productName,
        unit: item?.productUnit ?? ProductUnit.PIECE,
        missingQuantity: quantity.neg().toString(),
      });
    }
    if (lines.length > 0)
      throw new AppException(
        ErrorCode.INVENTORY_VOID_STOCK_BELOW_ZERO,
        HttpStatus.CONFLICT,
        { lines },
      );
  }

  private movementUnitCost(
    type: InventoryDocumentType,
    itemCost: Prisma.Decimal | null,
    balance: InventoryBalance,
    delta: Prisma.Decimal,
  ): Prisma.Decimal {
    if (
      type === InventoryDocumentType.RECEIPT ||
      (type === InventoryDocumentType.ADJUSTMENT && delta.gt(0))
    ) {
      return itemCost!;
    }
    return balance.averageUnitCost;
  }

  private movementType(type: InventoryDocumentType): InventoryMovementType {
    const types: Record<InventoryDocumentType, InventoryMovementType> = {
      RECEIPT: InventoryMovementType.RECEIPT,
      WRITE_OFF: InventoryMovementType.WRITE_OFF,
      ADJUSTMENT: InventoryMovementType.ADJUSTMENT,
      TRANSFER: InventoryMovementType.TRANSFER_OUT,
    };
    return types[type];
  }

  private assertCurrentDocument(
    current: InventoryDocument,
    expected: InventoryDocument,
  ): void {
    if (
      current.updatedAt.getTime() !== expected.updatedAt.getTime() ||
      current.destinationLocationId !== expected.destinationLocationId ||
      current.status !== expected.status
    )
      throw new AppException(
        ErrorCode.INVENTORY_DOCUMENT_CONCURRENT_UPDATE,
        HttpStatus.CONFLICT,
      );
  }

  private lockDocument(
    tx: Prisma.TransactionClient,
    documentId: string,
  ): Promise<unknown> {
    return tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "InventoryDocument" WHERE "id" = ${documentId} FOR UPDATE
    `);
  }

  private async findDocumentInTransaction(
    tx: Prisma.TransactionClient,
    locationId: string,
    documentId: string,
  ): Promise<InventoryDocumentWithItems> {
    const document = await tx.inventoryDocument.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: documentId, locationId },
      include: documentInclude,
    });
    if (!document) throw new NotFoundException('Inventory document not found');
    return document;
  }

  private async resolveTransferDestination(
    document: {
      destinationLocationId: string | null;
      items: readonly { productId: string }[];
    },
    tx: Prisma.TransactionClient,
  ) {
    if (!document.destinationLocationId) {
      throw new AppException(
        ErrorCode.INVENTORY_DESTINATION_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    const productIds = [
      ...new Set(document.items.map((item) => item.productId)),
    ];
    const rows = await this.products.resolveForInventory(
      document.destinationLocationId,
      productIds,
      tx,
    );
    if (rows.length !== productIds.length) {
      throw new AppException(
        ErrorCode.INVENTORY_PRODUCT_NOT_CONFIGURED,
        HttpStatus.BAD_REQUEST,
      );
    }
    return rows;
  }

  private async assertDocumentBusinessesActive(
    document: InventoryDocumentWithItems,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const locationIds = [
      ...new Set([
        document.locationId,
        ...(document.destinationLocationId
          ? [document.destinationLocationId]
          : []),
      ]),
    ].sort();
    for (const locationId of locationIds) {
      if (!(await this.locations.acquireActiveOperationLock(locationId, tx))) {
        throw new NotFoundException('Location not found');
      }
    }
  }

  private assertOpen(status: InventoryDocumentStatus): void {
    if (status !== InventoryDocumentStatus.OPEN) {
      throw new AppException(
        ErrorCode.INVENTORY_DOCUMENT_NOT_OPEN,
        HttpStatus.CONFLICT,
      );
    }
  }

  /** Run again as a whole on a deadlock: `operation` writes only to the database. */
  private inTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withTransactionRetry('inventory.document', () =>
      this.db.$transaction(operation, {
        maxWait: 5_000,
        timeout: 30_000,
      }),
    );
  }

  private text(value: string | null | undefined): string | null {
    return value?.trim() || null;
  }

  private async publish<TData>(
    tx: Prisma.TransactionClient,
    type: DomainEventType<TData>,
    data: TData,
    brandId: string,
    locationId: string,
    documentId: string,
    eventType: AuditEvent,
    actionType: AuditActionType,
    actor: AuditActor,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.publisher.publish(tx, type, {
      brandId,
      locationId,
      actor,
      subject: { type: AuditEntity.INVENTORY, id: documentId },
      data,
      audit: {
        entityType: AuditEntity.INVENTORY,
        entityId: documentId,
        eventType,
        actionType,
        payload: payload as AuditPayload,
      },
    });
  }
}
