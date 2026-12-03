import { LedgerAccountState } from './ledger-account-state.interface.js';
import { LedgerPlannedEntry } from './ledger-planned-entry.interface.js';

/** Journal lines of one change, in order, and the account state after them. */
export interface LedgerPlan extends LedgerAccountState {
  entries: LedgerPlannedEntry[];
}
