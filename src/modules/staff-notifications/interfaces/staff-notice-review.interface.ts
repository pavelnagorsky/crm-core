export interface StaffNoticeReview {
  id: string;
  locationId: string;
  bookingId: string | null;
  rating: number;
  authorFirstName: string | null;
  authorLastName: string | null;
  staffIds: string[];
  /** Imported reviews come from elsewhere: nobody is notified. */
  imported: boolean;
}
