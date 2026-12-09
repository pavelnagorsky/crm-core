export interface NoShowClientRow {
  clientId: string;
  firstName: string;
  lastName: string;
  noShows: number;
  cancellations: number;
  bookings: number;
  lastVisitAt: Date | null;
}
