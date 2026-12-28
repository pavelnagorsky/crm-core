import { Injectable } from '@nestjs/common';
import { InventoryDocument, InventoryMovement, Prisma } from '@prisma/client';
import { actionNow } from '../../shared/time/action-clock.js';
import { PaginatedResult } from '../../shared/interfaces/paginated-result.interface.js';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { CreateInventoryDocumentDto } from './dto/create-inventory-document.dto.js';
import { InventoryCountSheetRequestDto } from './dto/inventory-count-sheet-request.dto.js';
import { InventoryCountSheetItem } from './interfaces/inventory-count-sheet-item.interface.js';
import { InventoryCountsRequestDto } from './dto/inventory-counts-request.dto.js';
import { InventoryDocumentSearchRequestDto } from './dto/inventory-document-search-request.dto.js';
import { InventoryDocumentStatusCountsRequestDto } from './dto/inventory-document-status-counts-request.dto.js';
import { InventoryMovementSearchRequestDto } from './dto/inventory-movement-search-request.dto.js';
import { InventorySearchRequestDto } from './dto/inventory-search-request.dto.js';
import { UpdateInventoryDocumentDto } from './dto/update-inventory-document.dto.js';
import { InventoryDocumentTargetStatus } from './enums/inventory-document-target-status.enum.js';
import { InventoryBalanceView } from './interfaces/inventory-balance-view.interface.js';
import { InventoryMovementView } from './interfaces/inventory-movement-view.interface.js';
import { InventoryMovementExportFilter } from './interfaces/inventory-movement-export-filter.interface.js';
import { InventoryStockExportFilter } from './interfaces/inventory-stock-export-filter.interface.js';
import { InventoryCountsView } from './interfaces/inventory-counts-view.interface.js';
import { InventoryDocumentStatusCount } from './interfaces/inventory-document-status-count.interface.js';
import { InventoryDocumentWithItems } from './interfaces/inventory-document-with-items.interface.js';
import { InventoryReceiptLine } from './interfaces/inventory-receipt-line.interface.js';
import { InventorySaleCost } from './interfaces/inventory-sale-cost.interface.js';
import { InventorySaleLine } from './interfaces/inventory-sale-line.interface.js';
import { InventoryDocumentService } from './services/inventory-document.service.js';
import { InventoryPurchaseCostService } from './services/inventory-purchase-cost.service.js';
import { InventoryReadService } from './services/inventory-read.service.js';
import { InventoryReceiptImportService } from './services/inventory-receipt-import.service.js';
import { InventorySalesService } from './services/inventory-sales.service.js';
import { InventorySaleReversalService } from './services/inventory-sale-reversal.service.js';
import { InventorySaleOptions } from './interfaces/inventory-sale-options.interface.js';
import { InventoryReverseLine } from './interfaces/inventory-reverse-line.interface.js';
import { InventoryLowStockSummary } from './interfaces/inventory-low-stock-summary.interface.js';

@Injectable()
export class InventoryFacade {
  constructor(
    private readonly documents: InventoryDocumentService,
    private readonly read: InventoryReadService,
    private readonly sales: InventorySalesService,
    private readonly saleReversals: InventorySaleReversalService,
    private readonly purchaseCosts: InventoryPurchaseCostService,
    private readonly receipts: InventoryReceiptImportService,
  ) {}

  lowStock(locationId: string): Promise<InventoryLowStockSummary> {
    return this.read.lowStock(locationId);
  }

  /** Posted receipts of products just connected to the location, with their events. */
  postReceipts(
    locationId: string,
    lines: readonly InventoryReceiptLine[],
    note: string,
    actor: AuditActor,
    now: Date,
    tx: Prisma.TransactionClient,
  ): Promise<InventoryDocumentWithItems[]> {
    return this.receipts.post(locationId, lines, note, actor, now, tx);
  }

  /**
   * Last purchase unit cost (posted receipts) of each product line of the location, in the
   * product unit. Products never received are absent.
   */
  lastPurchaseUnitCosts(
    locationId: string,
    productLocationIds: readonly string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, Prisma.Decimal>> {
    return this.purchaseCosts.lastPurchaseUnitCosts(
      locationId,
      productLocationIds,
      tx,
    );
  }

  createDocument(
    locationId: string,
    dto: CreateInventoryDocumentDto,
    actor: AuditActor,
  ): Promise<InventoryDocument> {
    return this.documents.createDocument(locationId, dto, actor);
  }

  updateDocument(
    expected: InventoryDocument,
    dto: UpdateInventoryDocumentDto,
    actor: AuditActor,
  ): Promise<InventoryDocument> {
    return this.documents.updateDocument(expected, dto, actor);
  }

  changeDocumentStatus(
    expected: InventoryDocument,
    status: InventoryDocumentTargetStatus,
    actor: AuditActor,
  ): Promise<InventoryDocumentWithItems> {
    return this.documents.changeDocumentStatus(expected, status, actor);
  }

  findDocument(
    locationId: string,
    documentId: string,
  ): Promise<InventoryDocumentWithItems> {
    return this.read.findDocument(locationId, documentId);
  }

  searchDocuments(
    locationId: string,
    dto: InventoryDocumentSearchRequestDto,
  ): Promise<PaginatedResult<InventoryDocumentWithItems>> {
    return this.read.searchDocuments(locationId, dto);
  }

  getDocumentStatusCounts(
    locationId: string,
    dto: InventoryDocumentStatusCountsRequestDto,
  ): Promise<InventoryDocumentStatusCount[]> {
    return this.read.getDocumentStatusCounts(locationId, dto);
  }

  searchInventory(
    locationId: string,
    dto: InventorySearchRequestDto,
  ): Promise<PaginatedResult<InventoryBalanceView>> {
    return this.read.searchInventory(locationId, dto);
  }

  exportInventoryPage(
    locationId: string,
    filter: InventoryStockExportFilter,
    after: InventoryBalanceView | null,
    take: number,
  ): Promise<InventoryBalanceView[]> {
    return this.read.exportInventoryPage(locationId, filter, after, take);
  }

  countSheet(
    locationId: string,
    dto: InventoryCountSheetRequestDto,
  ): Promise<InventoryCountSheetItem[]> {
    return this.read.countSheet(locationId, dto);
  }

  getInventoryCounts(
    locationId: string,
    dto: InventoryCountsRequestDto,
  ): Promise<InventoryCountsView> {
    return this.read.getInventoryCounts(locationId, dto);
  }

  searchMovements(
    locationId: string,
    productId: string,
    dto: InventoryMovementSearchRequestDto,
  ): Promise<PaginatedResult<InventoryMovementView>> {
    return this.read.searchMovements(locationId, productId, dto);
  }

  exportMovementsPage(
    locationId: string,
    productId: string,
    filter: InventoryMovementExportFilter,
    after: InventoryMovement | null,
    take: number,
  ): Promise<InventoryMovementView[]> {
    return this.read.exportMovementsPage(
      locationId,
      productId,
      filter,
      after,
      take,
    );
  }

  /** See InventorySalesService.postSale: 409 INVENTORY_INSUFFICIENT_STOCK { lines } on a shortfall. */
  postSale(
    locationId: string,
    orderId: string,
    occurredAt: Date,
    lines: InventorySaleLine[],
    tx: Prisma.TransactionClient,
    options: InventorySaleOptions = {},
  ): Promise<InventorySaleCost[]> {
    return this.sales.postSale(
      locationId,
      orderId,
      occurredAt,
      lines,
      tx,
      options,
    );
  }

  /**
   * Puts sold stock of an order back: all of it (void), or the given parts of its lines (a
   * return), dated `occurredAt`.
   */
  reverse(
    tx: Prisma.TransactionClient,
    orderId: string,
    lines?: readonly InventoryReverseLine[],
    occurredAt = actionNow(),
  ): Promise<void> {
    return this.saleReversals.reverse(tx, orderId, lines, occurredAt);
  }
}
