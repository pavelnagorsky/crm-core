/** The id and amounts of a row of the bookings page, as the database returns them. */
export interface ClientBookingHistorySqlRow {
  id: string;
  currency: string;
  amount: string;
  products: string;
}
