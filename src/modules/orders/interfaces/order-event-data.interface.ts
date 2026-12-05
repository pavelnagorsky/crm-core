/** What an order event carries. */
export interface OrderEventData {
  orderId: string;
  /**
   * A return or void: the manager's note for the masters whose commission it corrects
   * (docs/refactoring-plan.md, D3). The payroll sync writes it on the corrections.
   */
  payrollNote?: string | null;
}
