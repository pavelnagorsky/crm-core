export interface HeldSessionQuery {
  locationId: string;
  staffIds: readonly string[];
  /** Sessions that overlap [startAt, endAt). */
  startAt: Date;
  endAt: Date;
  /** Sessions being moved: they do not block themselves. */
  excludeSessionIds?: readonly string[];
}
