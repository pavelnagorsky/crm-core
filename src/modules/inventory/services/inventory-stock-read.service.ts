import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { CountRow } from '../../../shared/database/interfaces/count-row.interface.js';
import { paginationSql } from '../../../shared/database/pagination-sql.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { productPurposeSql } from '../../products/utils/product-purpose.filter.js';
import { InventoryCountsRequestDto } from '../dto/inventory-counts-request.dto.js';
import { InventorySearchRequestDto } from '../dto/inventory-search-request.dto.js';
import { InventorySearchOrderBy } from '../enums/inventory-search-order-by.enum.js';
import { InventoryBalanceView } from '../interfaces/inventory-balance-view.interface.js';
import { InventoryCountsView } from '../interfaces/inventory-counts-view.interface.js';
import { InventoryStockCountsRow } from '../interfaces/inventory-stock-counts-row.interface.js';
import { InventoryStockExportFilter } from '../interfaces/inventory-stock-export-filter.interface.js';

const STOCK_COLUMNS = Prisma.sql`"productLocationId", "productId", "name", "sku", "barcode", "unit",
  "quantityOnHand", "averageUnitCost", "stockValue", "reorderLevel", "lowStock", "outOfStock", "updatedAt",
  "isForSale", "isForInternalUse"`;
/** Products never moved sort as the oldest update. */
const NO_UPDATE = Prisma.sql`TIMESTAMP '1970-01-01'`;

@Injectable()
export class InventoryStockReadService {
  constructor(private readonly db: DatabaseService) {}

  async search(
    locationId: string,
    dto: InventorySearchRequestDto,
  ): Promise<PaginatedResult<InventoryBalanceView>> {
    const where = Prisma.join(this.listConditions(locationId, dto), ' AND ');
    return this.db.$transaction(
      async (tx) => {
        const [count] = await tx.$queryRaw<
          CountRow[]
        >`SELECT COUNT(*) AS "totalItems" FROM "InventoryStockView" WHERE ${where}`;
        const items = await tx.$queryRaw<InventoryBalanceView[]>`
        SELECT ${STOCK_COLUMNS}
        FROM "InventoryStockView" WHERE ${where}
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
      FROM "InventoryStockView" WHERE ${Prisma.join(conditions, ' AND ')}
      ORDER BY ${this.orderBy(filter)} LIMIT ${take}`;
  }

  async counts(
    locationId: string,
    dto: InventoryCountsRequestDto,
  ): Promise<InventoryCountsView> {
    const [row] = await this.db.$queryRaw<InventoryStockCountsRow[]>`
      SELECT COUNT(*) AS "totalCount",
        COUNT(*) FILTER (WHERE "lowStock") AS "lowStockCount",
        COUNT(*) FILTER (WHERE "outOfStock") AS "outOfStockCount"
      FROM "InventoryStockView" WHERE ${Prisma.join(this.conditions(locationId, dto), ' AND ')}`;
    return {
      totalCount: Number(row.totalCount),
      lowStockCount: Number(row.lowStockCount),
      outOfStockCount: Number(row.outOfStockCount),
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
    return conditions;
  }

  private conditions(
    locationId: string,
    filter: Pick<InventoryCountsRequestDto, 'search' | 'productIds' | 'purpose'>,
  ): Prisma.Sql[] {
    const conditions = [
      Prisma.sql`"locationId" = ${locationId}`,
      productPurposeSql(filter.purpose),
    ];
    if (filter.productIds?.length)
      conditions.push(
        Prisma.sql`"productId" IN (${Prisma.join(filter.productIds)})`,
      );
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
    }
  }

  private descending(filter: InventoryStockExportFilter): boolean {
    return (filter.orderDirection ?? OrderDirection.ASC) === OrderDirection.DESC;
  }
}
