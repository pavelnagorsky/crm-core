import { PayrollSyncFailureKind } from '../enums/payroll-sync-failure-kind.enum.js';

/** A visit, a sale or a group session whose commissions the payroll sync gave up on, until the replay writes them. */
export interface PayrollSyncFailure {
  kind: PayrollSyncFailureKind;
  /** The visit, the sale or the group session. */
  sourceId: string;
  /** The location day of it, YYYY-MM-DD. */
  date: string;
  /** Masters of the visit, sellers of the sale or the trainer of the session that are still in the location. */
  staffNames: string[];
}
