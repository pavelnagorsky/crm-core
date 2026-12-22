/** A tile number with the same number of the previous period. */
export interface MetricValue {
  value: number;
  previous: number | null;
}
