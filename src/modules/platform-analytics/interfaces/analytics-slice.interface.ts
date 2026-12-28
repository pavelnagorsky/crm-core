export interface AnalyticsSlice {
  key: string;
  count: number;
  /** Whole percent; null: the base is too small. */
  share: number | null;
}
