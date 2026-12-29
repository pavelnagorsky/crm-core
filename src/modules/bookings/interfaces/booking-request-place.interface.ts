/** Where open requests are counted; `staffId` - only those this person takes part in. */
export interface BookingRequestPlace {
  locationId: string;
  staffId?: string;
}
