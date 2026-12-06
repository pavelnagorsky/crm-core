/** One count of promotion uses (PROMOTION_USAGE_CACHE). */
export interface PromotionUsageKey {
  locationId: string;
  ruleIds: readonly string[];
  clientId: string | null;
  /** Epoch ms of the limit window centre; only with a client. */
  atMs: number | null;
  bookingId: string | null;
  orderId: string | null;
}
