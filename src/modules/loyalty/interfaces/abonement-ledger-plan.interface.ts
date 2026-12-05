import { AbonementLedgerState } from './abonement-ledger-state.interface.js';
import { AbonementPlannedEntry } from './abonement-planned-entry.interface.js';

/** Abonement journal lines of one change, in order, and the state after them. */
export interface AbonementLedgerPlan extends AbonementLedgerState {
  entries: AbonementPlannedEntry[];
}
