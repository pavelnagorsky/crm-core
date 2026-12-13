/** A completed visit whose service with the shortest «Напомнить о повторе» is due again. */
export interface RepeatVisitOccasion {
  bookingId: string;
  clientId: string;
  /** The visit day in the zone of its location, YYYY-MM-DD. */
  visitDay: string;
  serviceId: string;
  staffId: string;
  intervalDays: number;
}
