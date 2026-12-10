import { XlsxFile } from '../xlsx/interfaces/xlsx-file.interface.js';
import { XlsxUtils } from '../xlsx/xlsx.utils.js';
import {
  ReportBlock,
  ReportCell,
} from './interfaces/report-block.interface.js';

/** The row of a block without rows. */
export const REPORT_EMPTY_ROW = 'Нет данных';

/**
 * A report of small tables on one sheet: each block is its title, its header (if any) and its rows,
 * with an empty row between blocks. Built in memory: a report is as long as its screen.
 */
export function reportSheetFile(
  filename: string,
  sheet: string,
  blocks: readonly ReportBlock[],
): XlsxFile {
  return XlsxUtils.write(filename, (book) => {
    const out = book.addSheet(sheet);
    blocks.forEach((block, index) => {
      if (index > 0) out.addRow([]);
      out.addRow([block.title]);
      if (block.header.length > 0) out.addRow([...block.header]);
      const rows: (readonly ReportCell[])[] =
        block.rows.length > 0 ? [...block.rows] : [[REPORT_EMPTY_ROW]];
      for (const row of rows) out.addRow(row);
    });
  });
}
