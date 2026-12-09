/** What an order event carries. */
export interface OrderEventData {
  orderId: string;
  /**
   * The client of the order before the change (the same as now unless the change moved it).
   * Lets the client read model recount a client the order left, also when it was deleted.
   * Absent in events published before 2026-12-08.
   */
  clientId?: string | null;
  /** Present on order.created. */
  number?: number;
  /**
   * A return or void: the manager's note for the masters whose commission it corrects
   * (docs/refactoring-plan.md, D3). The payroll sync writes it on the corrections.
   */
  payrollNote?: string | null;
}
