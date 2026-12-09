export interface ClientMonthCohortRow {
  /** Start of the month, location clock. */
  month: Date;
  /** Clients whose first visit in the brand was at the location in this month. */
  newClients: number;
  returned30: number;
  returned60: number;
  returned90: number;
}
