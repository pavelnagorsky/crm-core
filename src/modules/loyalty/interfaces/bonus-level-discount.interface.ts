/** The discount of the client's loyalty level (docs/loyalty-stage2-api.md, section 5). */
export interface BonusLevelDiscount {
  levelName: string;
  /** Basis points; null - none on services. */
  servicesBp: number | null;
  /** Basis points; null - none on products. */
  productsBp: number | null;
}
