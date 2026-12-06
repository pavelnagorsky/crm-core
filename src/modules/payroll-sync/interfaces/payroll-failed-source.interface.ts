import { PayrollSyncFailureKind } from '../enums/payroll-sync-failure-kind.enum.js';

/** A failed visit or sale before the staff names are read. */
export interface PayrollFailedSource {
  kind: PayrollSyncFailureKind;
  sourceId: string;
  date: string;
  staffIds: Set<string>;
}
