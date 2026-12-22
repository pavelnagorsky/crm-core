import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { InventoryFacade } from '../../inventory/inventory.facade.js';
import { ProductImportStore } from '../../products/services/product-import-store.service.js';
import { PRODUCT_IMPORT_TX_TIMEOUT_MS } from '../constants/product-import.constants.js';
import { ProductsImported } from '../events/product-import.events.js';
import { ProductImportAction } from '../enums/product-import-action.enum.js';
import { ProductImportPlanRow } from '../interfaces/product-import-plan-row.interface.js';
import { ProductImportPlan } from '../interfaces/product-import-plan.interface.js';
import { ProductImportResult } from '../interfaces/product-import-result.interface.js';
import { ProductImportScope } from '../interfaces/product-import-scope.interface.js';
import { ProductImportSheet } from '../interfaces/product-import-sheet.interface.js';
import { ProductImportUpload } from '../interfaces/product-import-upload.interface.js';
import { ProductImportValues } from '../interfaces/product-import-values.interface.js';
import { productImportHash } from '../rules/product-import-hash.rules.js';
import { planProductImport } from '../rules/product-import-plan.rules.js';
import { ProductImportSheetService } from './product-import-sheet.service.js';

type Accepted = ProductImportPlanRow & { values: ProductImportValues };

const countAction = (
  rows: ProductImportPlanRow[],
  action: ProductImportAction,
) => rows.filter((row) => row.action === action).length;

/** Products from an Excel file: the preview without writes and the import of exactly what it showed. */
@Injectable()
export class ProductImportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly sheets: ProductImportSheetService,
    private readonly store: ProductImportStore,
    private readonly inventory: InventoryFacade,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async preview(
    scope: ProductImportScope,
    file: ProductImportUpload | undefined,
  ): Promise<{ plan: ProductImportPlan; planHash: string }> {
    const plan = await this.plan(scope, await this.sheets.read(file));
    return {
      plan,
      planHash: productImportHash(scope.locationId, scope.canReceive, plan),
    };
  }

  async errorsFile(
    scope: ProductImportScope,
    file: ProductImportUpload | undefined,
  ): Promise<XlsxFile> {
    const sheet = await this.sheets.read(file);
    return this.sheets.errors(sheet, await this.plan(scope, sheet));
  }

  async import(
    scope: ProductImportScope,
    file: ProductImportUpload | undefined,
    planHash: string,
    createRows: ReadonlySet<number>,
    actor: AuditActor,
    now = new Date(),
  ): Promise<ProductImportResult> {
    const { brandId, locationId } = scope;
    const sheet = await this.sheets.read(file);
    // multer decodes the multipart file name as latin1; the browser sends utf8.
    const fileName = Buffer.from(file?.originalname ?? '', 'latin1')
      .toString('utf8')
      .slice(0, 255);
    const { plan, accepted, receipts } = await this.write(
      scope,
      sheet,
      fileName,
      planHash,
      createRows,
      actor,
      now,
    );
    const connected = countAction(accepted, ProductImportAction.CONNECT);
    const created = accepted.length - connected;
    await this.store.afterCommit(brandId, locationId);
    return {
      created,
      connected,
      similarSkipped:
        countAction(plan.rows, ProductImportAction.SIMILAR) - createRows.size,
      skipped: countAction(plan.rows, ProductImportAction.SKIPPED),
      errors: countAction(plan.rows, ProductImportAction.ERROR),
      receipts: receipts.map(({ id, items }) => ({
        id,
        products: items.length,
        totalCost: items
          .reduce(
            (sum, item) => sum.plus(item.totalCost ?? 0),
            new Prisma.Decimal(0),
          )
          .toFixed(2),
      })),
    };
  }

  private async write(
    scope: ProductImportScope,
    sheet: ProductImportSheet,
    fileName: string,
    planHash: string,
    createRows: ReadonlySet<number>,
    actor: AuditActor,
    now: Date,
  ) {
    const { brandId, locationId, canReceive } = scope;
    try {
      return await this.db.$transaction(
        async (tx) => {
          await this.store.lock(brandId, locationId, tx);
          // Checked under the lock: the user confirmed this plan, nothing else may be written.
          const plan = await this.plan(scope, sheet, tx);
          if (planHash !== productImportHash(locationId, canReceive, plan))
            throw this.changed();
          const accepted = this.accepted(plan, createRows);
          const lines = await this.store.write(
            brandId,
            locationId,
            accepted.map(({ productId, values }) => ({
              ...values,
              id: productId ?? randomUUID(),
              isNew: productId === null,
            })),
            tx,
          );
          const receipts = await this.inventory.postReceipts(
            locationId,
            lines,
            `Импорт товаров: ${fileName}`,
            actor,
            now,
            tx,
          );
          const connected = countAction(accepted, ProductImportAction.CONNECT);
          await this.publisher.publish(tx, ProductsImported, {
            brandId,
            locationId,
            actor,
            subject: { type: AuditEntity.PRODUCT, id: locationId },
            data: {
              locationId,
              created: accepted.length - connected,
              connected,
              receipts: receipts.length,
            },
            occurredAt: now,
            audit: {
              entityType: AuditEntity.PRODUCT,
              entityId: locationId,
              eventType: AuditEvent.PRODUCTS_IMPORTED,
              actionType: AuditActionType.CREATE,
              payload: {
                fileName,
                created: accepted.length - connected,
                connected,
                receipts: receipts.length,
              },
            },
          });
          return { plan, accepted, receipts };
        },
        { maxWait: 10_000, timeout: PRODUCT_IMPORT_TX_TIMEOUT_MS },
      );
    } catch (error: unknown) {
      // A product or a category created by hand meanwhile.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION
      )
        throw this.changed();
      throw error;
    }
  }

  private accepted(
    plan: ProductImportPlan,
    createRows: ReadonlySet<number>,
  ): Accepted[] {
    const similar = new Set(
      plan.rows
        .filter(({ action }) => action === ProductImportAction.SIMILAR)
        .map(({ row }) => row),
    );
    if ([...createRows].some((row) => !similar.has(row))) throw this.changed();
    const accepted = plan.rows.filter(
      (row): row is Accepted =>
        row.values !== null &&
        (row.action !== ProductImportAction.SIMILAR || createRows.has(row.row)),
    );
    if (accepted.length === 0)
      throw new AppException(
        ErrorCode.PRODUCT_IMPORT_NOTHING,
        HttpStatus.BAD_REQUEST,
      );
    return accepted;
  }

  private async plan(
    { brandId, locationId, canReceive }: ProductImportScope,
    sheet: ProductImportSheet,
    tx?: Prisma.TransactionClient,
  ): Promise<ProductImportPlan> {
    const products = await this.store.listProducts(brandId, locationId, tx);
    const categories = await this.store.listCategories(brandId, tx);
    return planProductImport(sheet, { products, categories }, canReceive);
  }

  private changed(): AppException {
    return new AppException(
      ErrorCode.PRODUCT_IMPORT_CHANGED,
      HttpStatus.CONFLICT,
    );
  }
}
