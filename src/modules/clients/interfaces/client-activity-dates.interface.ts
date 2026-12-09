/** Interval and segment boundaries of a client, calendar days `YYYY-MM-DD`. */
export interface ClientActivityDates {
  avgIntervalDays: number | null;
  sleepingFrom: string | null;
  goneFrom: string | null;
}
