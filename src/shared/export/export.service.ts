import { Injectable, Logger } from '@nestjs/common';
import { TimeUtils } from '../time/time.utils.js';
import { XlsxFile } from '../xlsx/interfaces/xlsx-file.interface.js';
import { XlsxSheetStream } from '../xlsx/interfaces/xlsx-sheet-stream.interface.js';
import { XlsxUtils } from '../xlsx/xlsx.utils.js';
import { EXPORT_PAGE_SIZE } from './constants/export.constants.js';
import { ExportSheetOptions } from './interfaces/export-sheet-options.interface.js';
import { ExportTableOptions } from './interfaces/export-table-options.interface.js';

/**
 * Exports of lists of any size: pages are read by keyset and written into the download as they
 * come, so memory does not grow with the list.
 */
@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);

  /** Items per page; specs lower it to walk several pages. */
  pageSize = EXPORT_PAGE_SIZE;

  /** Column widths fit the header and the first page: later rows are not known yet. */
  table<TItem, TRow extends Record<string, unknown>>(
    options: ExportTableOptions<TItem, TRow>,
  ): Promise<XlsxFile> {
    const day = TimeUtils.zonedDateStr(new Date(), options.timezone ?? 'UTC');
    return this.sheet<TItem>({
      filename: `${options.basename}-${day}.xlsx`,
      sheet: options.sheet,
      page: (after, take) => options.page(after, take),
      write: async (worksheet, items, first) => {
        const rows = await options.mapRows(items);
        if (first)
          worksheet.columns = XlsxUtils.fittedColumns(options.columns, rows);
        for (const row of rows) worksheet.addRow(row).commit();
      },
    });
  }

  /**
   * Reads and writes the first page before returning, so its errors are ordinary HTTP errors.
   * The rest is written while the file downloads; an error there stops the download and is logged.
   */
  async sheet<TItem>(options: ExportSheetOptions<TItem>): Promise<XlsxFile> {
    const take = this.pageSize;
    const first = await options.page(null, take);
    const output = XlsxUtils.sheetStream(
      options.filename,
      options.sheet,
      options.styles,
    );
    await options.write(output.worksheet, first, true);
    void this.writeRest(output, options, first, take);
    return output.file;
  }

  private async writeRest<TItem>(
    output: XlsxSheetStream,
    options: ExportSheetOptions<TItem>,
    first: TItem[],
    take: number,
  ): Promise<void> {
    try {
      let items = first;
      while (items.length >= take) {
        await output.drained();
        // The client left: nobody reads the rest.
        if (output.file.stream.destroyed) return;
        items = await options.page(items[items.length - 1], take);
        await options.write(output.worksheet, items, false);
      }
      options.end?.(output.worksheet);
      await output.end();
    } catch (error) {
      if (output.file.stream.destroyed) return;
      const failure = error instanceof Error ? error : new Error(String(error));
      this.logger.error(
        `Export ${options.filename} stopped: ${failure.message}`,
        failure.stack,
      );
      output.fail(failure);
    }
  }
}
