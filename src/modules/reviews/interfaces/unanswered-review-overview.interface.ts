export interface UnansweredReviewOverview {
  count: number;
  latest: { rating: number; excerpt: string } | null;
}
