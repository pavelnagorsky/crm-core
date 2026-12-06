/**
 * How a pricing session reads (docs/refactoring-plan.md, D5). PREVIEW: prices only shown, the
 * cached snapshot and promotion uses at most 30 seconds old. STORE: prices that are written, a
 * fresh snapshot; with a transaction the limited promotions are locked and counted in it.
 */
export enum PricingMode {
  PREVIEW = 'PREVIEW',
  STORE = 'STORE',
}
