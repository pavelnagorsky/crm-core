import ExcelJS from 'exceljs';
import { XlsxFile } from './xlsx-file.interface.js';

/** One worksheet written while it downloads: commit each row once it is complete. */
export interface XlsxSheetStream {
  file: XlsxFile;
  worksheet: ExcelJS.Worksheet;
  /** Resolves once the reader has taken the buffered bytes or the stream has closed. */
  drained(): Promise<void>;
  /** Commits the worksheet and the workbook; resolves after the reader takes the last byte. */
  end(): Promise<void>;
  /** Stops the download with an error. */
  fail(error: Error): void;
}
