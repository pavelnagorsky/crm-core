/** The few columns of a booking another module needs to check it is the live booking being edited. */
export interface BookingEditRef {
  id: string;
  locationId: string;
  createdAt: Date;
  deletedAt: Date | null;
}
