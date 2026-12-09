import { ClientImportRowReason } from '../enums/client-import-row-reason.enum.js';

/** A skipped row of the import file: its number on the sheet and the first problem found. */
export interface ClientImportFailedRow {
  row: number;
  reason: ClientImportRowReason;
}
