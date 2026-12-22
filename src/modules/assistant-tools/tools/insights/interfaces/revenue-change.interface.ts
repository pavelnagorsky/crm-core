/** How the revenue of one staff member or service moved against the previous period. */
export interface RevenueChange {
  name: string;
  /** Current minus previous, in money. */
  difference: number;
}
