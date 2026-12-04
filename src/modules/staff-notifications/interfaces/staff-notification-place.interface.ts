/** Where a notification happened. */
export interface StaffNotificationPlace {
  /** Null: the whole brand (a brand-scope definition only). */
  locationId: string | null;
  bookingId: string | null;
  reviewId: string | null;
}
