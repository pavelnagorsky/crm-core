import { PayrollSyncFailureKind } from '../enums/payroll-sync-failure-kind.enum.js';

/** A failed visit, sale or group session before the staff names are read. */
export interface PayrollFailedSource {
  kind: PayrollSyncFailureKind;
  sourceId: string;
  date: string;
  staffIds: Set<string>;
}
