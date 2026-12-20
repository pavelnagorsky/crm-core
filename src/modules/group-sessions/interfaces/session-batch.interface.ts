/** What the sessions inserted together share. */
export interface SessionBatch {
  locationId: string;
  serviceId: string;
  seriesId: string | null;
  createdByUserId: string | null;
  /** null: closed for online booking until the permanent members are enrolled. */
  openedAt: Date | null;
}
