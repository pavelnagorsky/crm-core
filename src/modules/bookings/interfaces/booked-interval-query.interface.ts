export interface BookedIntervalQuery {
  locationId: string;
  staffIds: readonly string[];
  /** Items that overlap [startAt, endAt). */
  startAt: Date;
  endAt: Date;
  /** Items of the visit being moved or restored: they do not block it. */
  excludeItemIds?: readonly string[];
}
