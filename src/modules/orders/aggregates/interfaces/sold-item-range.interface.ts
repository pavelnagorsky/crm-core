/** What the sold product lines of a report are narrowed by. */
export interface SoldItemRange {
  locationIds: string[];
  from: Date;
  to: Date;
  staffId?: string;
  catalogItemId?: string;
  categoryId?: string;
}
