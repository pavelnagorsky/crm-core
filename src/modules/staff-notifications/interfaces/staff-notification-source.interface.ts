/** What a notification is made from: at least where it happened. */
export interface StaffNotificationSource {
  locationId: string;
  bookingId: string | null;
  reviewId: string | null;
}
