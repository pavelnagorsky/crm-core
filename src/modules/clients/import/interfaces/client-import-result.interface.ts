import { ClientImportFailedRow } from './client-import-failed-row.interface.js';

export interface ClientImportResult {
  successCount: number;
  /** Phones the brand already has: those rows add nothing. */
  existingCount: number;
  /** Repeats of a phone within the file, merged into its first row. */
  mergedCount: number;
  errorCount: number;
  /** The first `CLIENT_IMPORT_MAX_FAILED_ROWS` skipped rows. */
  failedRows: ClientImportFailedRow[];
  failedRowsTruncated: boolean;
}
