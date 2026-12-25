/** What decides whose booking it is: the location and the staff of its items. */
export interface BookingParticipation {
  locationId: string;
  items: readonly { staffId: string }[];
}
