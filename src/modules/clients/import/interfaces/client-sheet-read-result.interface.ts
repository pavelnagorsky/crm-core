import { ClientImportFileReason } from '../enums/client-import-file-reason.enum.js';
import { ClientSheetColumn } from '../enums/client-sheet-column.enum.js';
import { ClientImportFailedRow } from './client-import-failed-row.interface.js';
import { ClientImportRow } from './client-import-row.interface.js';

export type ClientSheetReadResult =
  | {
      ok: true;
      rows: ClientImportRow[];
      /** Every skipped row, in sheet order. */
      failedRows: ClientImportFailedRow[];
      mergedCount: number;
    }
  | {
      ok: false;
      reason: ClientImportFileReason;
      missingColumns?: ClientSheetColumn[];
    };
