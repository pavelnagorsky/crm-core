/** Clients brought from another program; `lastImportedAt` is null when there were none. */
export interface ClientImportSummary {
  count: number;
  lastImportedAt: Date | null;
}
