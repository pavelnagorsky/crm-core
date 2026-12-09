export interface ClientVisitIntervalBucket {
  bucket: Date;
  /** Average calendar days between a client's visit and the one before it. */
  avgDays: number;
  visits: number;
}

export interface ClientVisitIntervalReport {
  summary: { avgDays: number; visits: number };
  series: ClientVisitIntervalBucket[];
}
