import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { XlsxBook } from '../../../shared/xlsx/interfaces/xlsx-book.interface.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { XlsxSheet } from '../../../shared/xlsx/interfaces/xlsx-sheet.interface.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import {
  PRODUCT_IMPORT_ALIASES,
  PRODUCT_IMPORT_ERROR_HEADER,
  PRODUCT_IMPORT_ERROR_TEXTS,
  PRODUCT_IMPORT_ERRORS_FILE,
  PRODUCT_IMPORT_HEADERS,
  PRODUCT_IMPORT_HINTS,
  PRODUCT_IMPORT_HINTS_SHEET_NAME,
  PRODUCT_IMPORT_MAX_ROWS,
  PRODUCT_IMPORT_SHEET_NAME,
  PRODUCT_IMPORT_TEMPLATE_FILE,
} from '../constants/product-import.constants.js';
import { ProductImportColumn } from '../enums/product-import-column.enum.js';
import { ProductImportFileReason } from '../enums/product-import-file-reason.enum.js';
import { ProductImportPlan } from '../interfaces/product-import-plan.interface.js';
import { ProductImportSheet } from '../interfaces/product-import-sheet.interface.js';
import { ProductImportUpload } from '../interfaces/product-import-upload.interface.js';
import { importKey } from '../rules/product-import-cell.rules.js';

const COLUMNS = Object.values(ProductImportColumn);
const TEXT_COLUMNS: readonly ProductImportColumn[] = [
  ProductImportColumn.SKU,
  ProductImportColumn.BARCODE,
];

/** The product file: reading the upload, the template and the file of rows with errors. */
@Injectable()
export class ProductImportSheetService {
  /** 400 PRODUCT_IMPORT_FILE_INVALID { reason[, columns] } for a file that cannot be read. */
  async read(
    file: ProductImportUpload | undefined,
  ): Promise<ProductImportSheet> {
    if (!file || file.size === 0)
      throw this.invalid(ProductImportFileReason.MISSING);
    if (!XlsxUtils.isXlsx(file))
      throw this.invalid(ProductImportFileReason.UNSUPPORTED_TYPE);
    const book = await XlsxUtils.readBook(file.buffer);
    const grid = book?.sheet(PRODUCT_IMPORT_SHEET_NAME) ?? book?.first();
    if (!grid) throw this.invalid(ProductImportFileReason.CORRUPT);

    const known = new Map(
      COLUMNS.flatMap((column) =>
        PRODUCT_IMPORT_ALIASES[column].map((alias) => [alias, column] as const),
      ),
    );
    const indexes: Partial<Record<ProductImportColumn, number>> = {};
    const headers = { ...PRODUCT_IMPORT_HEADERS };
    grid.row(1).each((text, index) => {
      const column = known.get(importKey(text));
      if (!column || indexes[column] != null) return;
      indexes[column] = index;
      headers[column] = text;
    });
    if (indexes[ProductImportColumn.NAME] == null)
      throw this.invalid(ProductImportFileReason.MISSING_COLUMNS, [
        PRODUCT_IMPORT_HEADERS[ProductImportColumn.NAME],
      ]);

    const rows: ProductImportSheet['rows'] = [];
    for (let row = 2; row <= grid.rowCount; row += 1) {
      const source = grid.row(row);
      const cells = Object.fromEntries(
        COLUMNS.map((column) => {
          const index = indexes[column];
          return [column, index == null ? '' : source.text(index)];
        }),
      ) as Record<ProductImportColumn, string>;
      if (COLUMNS.every((column) => !cells[column])) continue;
      rows.push({ row, cells });
      if (rows.length > PRODUCT_IMPORT_MAX_ROWS)
        throw this.invalid(ProductImportFileReason.TOO_MANY_ROWS);
    }
    if (rows.length === 0) throw this.invalid(ProductImportFileReason.EMPTY);
    return { headers, rows };
  }

  /** The examples stand on the hints sheet: on the data sheet they would be imported. */
  template(): XlsxFile {
    return XlsxUtils.write(PRODUCT_IMPORT_TEMPLATE_FILE, (book) => {
      this.addSheet(book);
      const hints = book.addSheet(PRODUCT_IMPORT_HINTS_SHEET_NAME);
      hints.setColumns([
        { header: 'Колонка', key: 'column' },
        { header: 'Как заполнить', key: 'hint' },
        { header: 'Пример', key: 'example' },
      ]);
      for (const [column, hint, example] of PRODUCT_IMPORT_HINTS)
        hints.addRow({ column: PRODUCT_IMPORT_HEADERS[column], hint, example });
    });
  }

  errors(sheet: ProductImportSheet, plan: ProductImportPlan): XlsxFile {
    const cells = new Map(sheet.rows.map((row) => [row.row, row.cells]));
    return XlsxUtils.write(PRODUCT_IMPORT_ERRORS_FILE, (book) => {
      const target = this.addSheet(book, true);
      for (const { row, errors } of plan.rows) {
        if (errors.length === 0) continue;
        target.addRow({
          ...cells.get(row),
          error: [
            ...new Set(
              errors.map(({ code }) => PRODUCT_IMPORT_ERROR_TEXTS[code]),
            ),
          ].join('; '),
        });
      }
    });
  }

  private addSheet(book: XlsxBook, withErrors = false): XlsxSheet {
    const sheet = book.addSheet(PRODUCT_IMPORT_SHEET_NAME);
    sheet.setColumns([
      ...COLUMNS.map((column) => ({
        header: PRODUCT_IMPORT_HEADERS[column],
        key: column,
        text: TEXT_COLUMNS.includes(column),
      })),
      ...(withErrors
        ? [{ header: PRODUCT_IMPORT_ERROR_HEADER, key: 'error' }]
        : []),
    ]);
    return sheet;
  }

  private invalid(
    reason: ProductImportFileReason,
    columns?: string[],
  ): AppException {
    return new AppException(
      ErrorCode.PRODUCT_IMPORT_FILE_INVALID,
      HttpStatus.BAD_REQUEST,
      { reason, ...(columns ? { columns } : {}) },
    );
  }
}
