import { PayrollSyncFailureKind } from '../enums/payroll-sync-failure-kind.enum.js';

/** A visit or a sale whose commissions the payroll sync gave up on, until the replay writes them. */
export interface PayrollSyncFailure {
  kind: PayrollSyncFailureKind;
  /** The visit or the sale. */
  sourceId: string;
  /** The location day of the visit or the sale, YYYY-MM-DD. */
  date: string;
  /** Masters of the visit or sellers of the sale that are still in the location. */
  staffNames: string[];
}
