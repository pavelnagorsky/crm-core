/** A future booking that a release would take off an abonement. */
export interface AbonementReleasePreviewItem {
  bookingId: string;
  startAt: Date;
  serviceTitle: string;
  staffName: string;
}
