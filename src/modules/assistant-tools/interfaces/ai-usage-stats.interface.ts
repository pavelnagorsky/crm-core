/** Brand tool calls of the last 30 days, from the daily totals. */
export interface AiUsageStats {
  /** Brands with calls in the last 7 days. */
  activeBrands: number;
  calls: number;
  programs: { clientName: string; brands: number; calls: number }[];
  tools: { tool: string; calls: number; errors: number }[];
}
