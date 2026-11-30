/** A row of a history list with the place it belongs to and whether the caller can open it. */
export interface ClientHistoryEntry<T> {
  row: T;
  locationName: string;
  timezone: string;
  canOpen: boolean;
}
