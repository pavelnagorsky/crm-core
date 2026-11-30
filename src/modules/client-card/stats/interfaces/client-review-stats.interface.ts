export interface ClientReviewStats {
  count: number;
  /** Average rating with one decimal; null without published reviews. */
  average: number | null;
}
