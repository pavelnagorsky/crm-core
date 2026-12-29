import { HttpStatus, Injectable } from '@nestjs/common';
import {
  InventoryDocumentStatus,
  InventoryDocumentType,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { CountRow } from '../../../shared/database/pagination/interfaces/count-row.interface.js';
import { paginationSql } from '../../../shared/database/pagination/pagination-sql.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { productPurposeSql } from '../../products/utils/product-purpose.filter.js';
import { ProductPurpose } from '../../products/enums/product-purpose.enum.js';
import { InventoryCountSheetRequestDto } from '../dto/inventory-count-sheet-request.dto.js';
import { InventoryCountsRequestDto } from '../dto/inventory-counts-request.dto.js';
import { InventorySearchRequestDto } from '../dto/inventory-search-request.dto.js';
import { InventorySearchOrderBy } from '../enums/inventory-search-order-by.enum.js';
import { InventoryBalanceView } from '../interfaces/inventory-balance-view.interface.js';
import { InventoryCountsView } from '../interfaces/inventory-counts-view.interface.js';
import { InventoryStockCountsRow } from '../interfaces/inventory-stock-counts-row.interface.js';
import { InventoryStockExportFilter } from '../interfaces/inventory-stock-export-filter.interface.js';
import { InventoryLowStockSummary } from '../interfaces/inventory-low-stock-summary.interface.js';
import { InventoryCountSheetItem } from '../interfaces/inventory-count-sheet-item.interface.js';
import {
  INVENTORY_DEAD_STOCK_DAYS,
  INVENTORY_USAGE_DAYS,
  inventorySoldSql,
  inventoryUsageSince,
  inventoryUsedSql,
  inventoryWrittenOffSql,
} from '../utils/inventory-usage.sql.js';

/** The most rows of a count sheet: more is a 400, the sheet is for a count of one shelf set. */
export const COUNT_SHEET_MAX_ROWS = 2000;

/** Days the stock lasts: 0 with nothing on hand, null with no outflow in the window. */
const DAYS_LEFT = Prisma.sql`CASE
  WHEN "quantityOnHand" <= 0 THEN 0
  WHEN "soldLast30Days" + "writtenOffLast30Days" <= 0 THEN NULL
  ELSE FLOOR("quantityOnHand" * ${INVENTORY_USAGE_DAYS}::int / ("soldLast30Days" + "writtenOffLast30Days"))::int
END`;
const OUTFLOW = Prisma.sql`("soldLast30Days" + "writtenOffLast30Days")`;
/** No sales and no write-offs for the dead stock window. */
const DEAD_STOCK = Prisma.sql`("quantityOnHand" > 0 AND NOT "usedRecently")`;
/** Sentinels that put products with no forecast last in either direction. */
const NO_FORECAST_ASC = 2147483647;
const NO_FORECAST_DESC = -1;

const STOCK_COLUMNS = Prisma.sql`"productLocationId", "productId", "name", "sku", "barcode", "unit",
  "quantityOnHand", "averageUnitCost", "stockValue", "reorderLevel", "lowStock", "outOfStock", "updatedAt",
  "isForSale", "isForInternalUse", "soldLast30Days", "writtenOffLast30Days", ${DAYS_LEFT} AS "daysLeft"`;
/** Products never moved sort as the oldest update. */
const NO_UPDATE = Prisma.sql`TIMESTAMP '1970-01-01'`;

@Injectable()
export class InventoryStockReadService {
  constructor(private readonly db: DatabaseService) {}

  async lowStock(locationId: string): Promise<InventoryLowStockSummary> {
    const dto: InventorySearchRequestDto = {
      page: 1,
      pageSize: 1,
      lowStock: true,
    };
    const [counts, page] = await Promise.all([
      this.counts(locationId, {}),
      this.search(locationId, dto),
    ]);
    const first = page.items[0];
    return {
      count: counts.lowStockCount,
      first: first
        ? {
            name: first.name,
            quantity: first.quantityOnHand.toString(),
            unit: first.unit,
          }
        : null,
    };
  }

  async search(
    locationId: string,
    dto: InventorySearchRequestDto,
  ): Promise<PaginatedResult<InventoryBalanceView>> {
    const where = Prisma.join(this.listConditions(locationId, dto), ' AND ');
    return this.db.$transaction(
      async () => {
        const [count] = await this.db.$queryRaw<
          CountRow[]
        >`SELECT COUNT(*) AS "totalItems" FROM ${this.source(dto.purpose)} WHERE ${where}`;
        const items = await this.db.$queryRaw<InventoryBalanceView[]>`
        SELECT ${STOCK_COLUMNS}
        FROM ${this.source(dto.purpose)} WHERE ${where}
        ORDER BY ${this.orderBy(dto)} ${paginationSql(dto)}`;
        return { items, totalItems: Number(count.totalItems) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /**
   * Up to `take` rows after `after` in the list order and filters, for the export: a row-value
   * keyset on the order expression and the product location id.
   */
  exportPage(
    locationId: string,
    filter: InventoryStockExportFilter,
    after: InventoryBalanceView | null,
    take: number,
  ): Promise<InventoryBalanceView[]> {
    const conditions = this.listConditions(locationId, filter);
    if (after) conditions.push(this.afterCondition(filter, after));
    return this.db.$queryRaw<InventoryBalanceView[]>`
      SELECT ${STOCK_COLUMNS}
      FROM ${this.source(filter.purpose)} WHERE ${Prisma.join(conditions, ' AND ')}
      ORDER BY ${this.orderBy(filter)} LIMIT ${take}`;
  }

  /**
   * The products of the location for a count: every row of the filter, by name. The quantity
   * is the one on hand now; `missingQuantity` is what is short of the minimum stock.
   * More than COUNT_SHEET_MAX_ROWS rows is a 400.
   */
  async countSheet(
    locationId: string,
    dto: InventoryCountSheetRequestDto,
  ): Promise<InventoryCountSheetItem[]> {
    const conditions = this.conditions(locationId, { purpose: dto.purpose });
    if (dto.lowStock !== undefined)
      conditions.push(Prisma.sql`"lowStock" = ${dto.lowStock}`);
    const items = await this.db.$queryRaw<InventoryCountSheetItem[]>`
      SELECT "productId", "productLocationId", "name", "sku", "barcode", "unit",
        "quantityOnHand", "averageUnitCost", "reorderLevel",
        GREATEST("reorderLevel" - "quantityOnHand", 0) AS "missingQuantity"
      FROM "InventoryStockView" v WHERE ${Prisma.join(conditions, ' AND ')}
      ORDER BY "name" COLLATE "catalog_ru" ASC, "productLocationId" COLLATE "C" ASC
      LIMIT ${COUNT_SHEET_MAX_ROWS + 1}`;
    if (items.length > COUNT_SHEET_MAX_ROWS)
      throw new AppException(
        ErrorCode.INVENTORY_COUNT_SHEET_TOO_LARGE,
        HttpStatus.BAD_REQUEST,
      );
    return items;
  }

  async counts(
    locationId: string,
    dto: InventoryCountsRequestDto,
  ): Promise<InventoryCountsView> {
    const [row] = await this.db.$queryRaw<InventoryStockCountsRow[]>`
      SELECT COUNT(*) AS "totalCount",
        COUNT(*) FILTER (WHERE "lowStock") AS "lowStockCount",
        COUNT(*) FILTER (WHERE "outOfStock") AS "outOfStockCount",
        COALESCE(SUM("stockValue"), 0) AS "stockValue",
        COUNT(*) FILTER (WHERE ${DEAD_STOCK}) AS "deadStockCount"
      FROM ${this.source(dto.purpose)} WHERE ${Prisma.join(this.conditions(locationId, dto), ' AND ')}`;
    return {
      totalCount: Number(row.totalCount),
      lowStockCount: Number(row.lowStockCount),
      outOfStockCount: Number(row.outOfStockCount),
      stockValue: row.stockValue,
      deadStockCount: Number(row.deadStockCount),
    };
  }

  private listConditions(
    locationId: string,
    filter: InventoryStockExportFilter,
  ): Prisma.Sql[] {
    const conditions = this.conditions(locationId, filter);
    if (filter.lowStock !== undefined)
      conditions.push(Prisma.sql`"lowStock" = ${filter.lowStock}`);
    if (filter.outOfStock !== undefined)
      conditions.push(Prisma.sql`"outOfStock" = ${filter.outOfStock}`);
    if (filter.deadStock !== undefined)
      conditions.push(
        filter.deadStock ? DEAD_STOCK : Prisma.sql`NOT ${DEAD_STOCK}`,
      );
    return conditions;
  }

  /**
   * The stock view with the outflow of the product: sold and written off in the last 30
   * days, and whether it was used at all in the dead stock window. One pass over the
   * movements of the product (index productLocationId, occurredAt).
   */
  private source(purpose: ProductPurpose | undefined): Prisma.Sql {
    const now = new Date();
    const inWindow = Prisma.sql`im."occurredAt" >= ${inventoryUsageSince(INVENTORY_USAGE_DAYS, now)}`;
    return Prisma.sql`"InventoryStockView" v LEFT JOIN LATERAL (
      SELECT ${inventorySoldSql(inWindow)} AS "soldLast30Days",
        ${inventoryWrittenOffSql(inWindow)} AS "writtenOffLast30Days",
        COALESCE(bool_or(${inventoryUsedSql(purpose, Prisma.sql`v`)}), false) AS "usedRecently"
      FROM "InventoryMovement" im
      WHERE im."productLocationId" = v."productLocationId"
        AND im."occurredAt" >= ${inventoryUsageSince(INVENTORY_DEAD_STOCK_DAYS, now)}
    ) stock_usage ON true`;
  }

  private conditions(
    locationId: string,
    filter: Pick<
      InventoryCountsRequestDto,
      'search' | 'productIds' | 'purpose' | 'categoryIds' | 'supplierId'
    >,
  ): Prisma.Sql[] {
    const conditions = [
      Prisma.sql`"locationId" = ${locationId}`,
      productPurposeSql(filter.purpose),
    ];
    if (filter.productIds?.length)
      conditions.push(
        Prisma.sql`"productId" IN (${Prisma.join(filter.productIds)})`,
      );
    if (filter.categoryIds?.length)
      conditions.push(
        Prisma.sql`"categoryId" IN (${Prisma.join(filter.categoryIds)})`,
      );
    if (filter.supplierId)
      // A posted receipt of this supplier with a line of the product in the location.
      conditions.push(Prisma.sql`EXISTS (
        SELECT 1 FROM "InventoryDocument" received
        JOIN "InventoryDocumentItem" received_item ON received_item."documentId" = received."id"
        WHERE received."supplierId" = ${filter.supplierId}
          AND received."type" = CAST(${InventoryDocumentType.RECEIPT} AS "InventoryDocumentType")
          AND received."status" = CAST(${InventoryDocumentStatus.POSTED} AS "InventoryDocumentStatus")
          AND received."locationId" = v."locationId"
          AND received_item."productLocationId" = v."productLocationId")`);
    const search = filter.search?.trim().toLocaleLowerCase('ru');
    if (search) {
      // strpos treats '%' and '_' literally, matching the former JS includes search.
      conditions.push(Prisma.sql`(strpos(lower("name" COLLATE "catalog_ru") COLLATE "C", ${search}) > 0
        OR strpos(lower(COALESCE("sku", '') COLLATE "catalog_ru") COLLATE "C", ${search}) > 0
        OR strpos(lower(COALESCE("barcode", '') COLLATE "catalog_ru") COLLATE "C", ${search}) > 0)`);
    }
    return conditions;
  }

  /** The list order; the product location id keeps it stable. */
  private orderBy(filter: InventoryStockExportFilter): Prisma.Sql {
    const direction = this.descending(filter) ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    return Prisma.sql`${this.orderField(filter)} ${direction}, "productLocationId" COLLATE "C" ASC`;
  }

  /** Rows after `after`: the id goes up whichever way the field is sorted. */
  private afterCondition(
    filter: InventoryStockExportFilter,
    after: InventoryBalanceView,
  ): Prisma.Sql {
    const field = this.orderField(filter);
    const value = this.orderValue(filter, after);
    const beyond = this.descending(filter)
      ? Prisma.sql`${field} < ${value}`
      : Prisma.sql`${field} > ${value}`;
    return Prisma.sql`(${beyond} OR (${field} = ${value}
      AND "productLocationId" COLLATE "C" > ${after.productLocationId}))`;
  }

  private orderField(filter: InventoryStockExportFilter): Prisma.Sql {
    switch (filter.orderBy ?? InventorySearchOrderBy.NAME) {
      case InventorySearchOrderBy.NAME:
        return Prisma.sql`"name" COLLATE "catalog_ru"`;
      case InventorySearchOrderBy.QUANTITY_ON_HAND:
        return Prisma.sql`"quantityOnHand"`;
      case InventorySearchOrderBy.STOCK_VALUE:
        return Prisma.sql`"stockValue"`;
      case InventorySearchOrderBy.UPDATED_AT:
        return Prisma.sql`COALESCE("updatedAt", ${NO_UPDATE})`;
      case InventorySearchOrderBy.DAYS_LEFT:
        return Prisma.sql`COALESCE(${DAYS_LEFT}, ${this.noForecast(filter)}::int)`;
      case InventorySearchOrderBy.OUTFLOW_LAST_30_DAYS:
        return OUTFLOW;
    }
  }

  private orderValue(
    filter: InventoryStockExportFilter,
    row: InventoryBalanceView,
  ): Prisma.Sql {
    switch (filter.orderBy ?? InventorySearchOrderBy.NAME) {
      case InventorySearchOrderBy.NAME:
        return Prisma.sql`${row.name}`;
      case InventorySearchOrderBy.QUANTITY_ON_HAND:
        return Prisma.sql`${row.quantityOnHand.toString()}::numeric`;
      case InventorySearchOrderBy.STOCK_VALUE:
        return Prisma.sql`${row.stockValue.toString()}::numeric`;
      case InventorySearchOrderBy.UPDATED_AT:
        // The view keeps UTC wall time without a zone.
        return row.updatedAt
          ? Prisma.sql`${row.updatedAt.toISOString()}::timestamp`
          : NO_UPDATE;
      case InventorySearchOrderBy.DAYS_LEFT:
        return Prisma.sql`${row.daysLeft ?? this.noForecast(filter)}::int`;
      case InventorySearchOrderBy.OUTFLOW_LAST_30_DAYS:
        return Prisma.sql`${row.soldLast30Days.plus(row.writtenOffLast30Days).toString()}::numeric`;
    }
  }

  /** The key of a product with no forecast: after all the others in either direction. */
  private noForecast(filter: InventoryStockExportFilter): number {
    return this.descending(filter) ? NO_FORECAST_DESC : NO_FORECAST_ASC;
  }

  private descending(filter: InventoryStockExportFilter): boolean {
    return (filter.orderDirection ?? OrderDirection.ASC) === OrderDirection.DESC;
  }
}
