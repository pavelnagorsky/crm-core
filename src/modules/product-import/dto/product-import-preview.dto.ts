import { ApiProperty } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import {
  PRODUCT_IMPORT_LISTED_ERRORS,
  PRODUCT_IMPORT_LISTED_ROWS,
} from '../constants/product-import.constants.js';
import { ProductImportAction } from '../enums/product-import-action.enum.js';
import { ProductImportRowAction } from '../enums/product-import-row-action.enum.js';
import { ProductImportPlan } from '../interfaces/product-import-plan.interface.js';
import { ProductImportCountsDto } from './product-import-counts.dto.js';
import { ProductImportErrorDto } from './product-import-error.dto.js';
import { ProductImportRowDto } from './product-import-row.dto.js';
import { ProductImportSimilarDto } from './product-import-similar.dto.js';
import { ProductImportStockDto } from './product-import-stock.dto.js';

export class ProductImportPreviewDto {
  @ApiProperty({
    type: String,
    description: 'Sent back with the import: only this plan may be written.',
  })
  planHash: string;

  @ApiProperty({ type: () => ProductImportCountsDto })
  counts: ProductImportCountsDto;

  @ApiProperty({
    type: () => ProductImportRowDto,
    isArray: true,
    description: 'Created and connected products, the first 50.',
  })
  rows: ProductImportRowDto[];

  @ApiProperty({
    type: () => ProductImportSimilarDto,
    isArray: true,
    description: 'All rows that need a decision.',
  })
  similar: ProductImportSimilarDto[];

  @ApiProperty({
    type: () => ProductImportErrorDto,
    isArray: true,
    description: 'The first 200 errors.',
  })
  errors: ProductImportErrorDto[];

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Without similar rows.',
  })
  newCategories: string[];

  @ApiProperty({
    type: () => ProductImportStockDto,
    nullable: true,
    description: 'Without similar rows.',
  })
  stock: ProductImportStockDto | null;

  @ApiProperty({
    type: Boolean,
    description: 'The file has stock, the user may not receive it.',
  })
  stockSkipped: boolean;

  static fromPlan(
    { rows, stockSkipped }: ProductImportPlan,
    planHash: string,
  ): ProductImportPreviewDto {
    const count = (action: ProductImportAction) =>
      rows.filter((row) => row.action === action).length;
    const listed = rows.flatMap(({ row, action, values }) =>
      values && action !== ProductImportAction.SIMILAR
        ? [{ row, action, values }]
        : [],
    );
    const received = listed.flatMap(({ values }) => values.totalCost ?? []);
    return Object.assign(new ProductImportPreviewDto(), {
      planHash,
      counts: {
        rows: rows.length,
        create: count(ProductImportAction.CREATE),
        connect: count(ProductImportAction.CONNECT),
        similar: count(ProductImportAction.SIMILAR),
        skipped: count(ProductImportAction.SKIPPED),
        errors: count(ProductImportAction.ERROR),
      },
      rows: listed
        .slice(0, PRODUCT_IMPORT_LISTED_ROWS)
        .map(({ row, action, values }) => ({
          row,
          action:
            action === ProductImportAction.CONNECT
              ? ProductImportRowAction.CONNECT
              : ProductImportRowAction.CREATE,
          name: values.name,
          categoryName: values.categoryName,
          categoryIsNew: values.categoryIsNew,
          sku: values.sku,
          unit: values.unit,
          retailPrice: values.retailPrice,
          quantity: values.quantity,
          unitCost: values.unitCost,
        })),
      similar: rows.flatMap(({ row, action, values, match }) =>
        action === ProductImportAction.SIMILAR && values && match
          ? [
              {
                row,
                name: values.name,
                matchName: match.name,
                matchSku: match.sku,
                matchRow: match.row,
                categoryName: values.categoryName,
                categoryIsNew: values.categoryIsNew,
                quantity: values.quantity,
                totalCost: values.totalCost,
              },
            ]
          : [],
      ),
      errors: rows
        .flatMap(({ errors }) => errors)
        .slice(0, PRODUCT_IMPORT_LISTED_ERRORS),
      newCategories: [
        ...new Set(
          listed.flatMap(({ values }) =>
            values.categoryIsNew && values.categoryName
              ? [values.categoryName]
              : [],
          ),
        ),
      ],
      stock:
        received.length > 0
          ? {
              products: received.length,
              totalCost: received
                .reduce((sum, cost) => sum.plus(cost), new Prisma.Decimal(0))
                .toFixed(2),
            }
          : null,
      stockSkipped,
    });
  }
}
