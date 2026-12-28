/** A kept balance that differs from its journal. */
export interface LedgerDifferenceRow {
  id: string;
  kept: string;
  journal: string;
}
