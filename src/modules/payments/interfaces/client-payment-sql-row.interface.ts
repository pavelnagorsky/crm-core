/** A row of the payments list as the database returns it. */
export interface ClientPaymentSqlRow {
  id: string;
  locationId: string;
  currency: string;
  occurredAt: Date;
  type: string;
  method: string;
  amount: string;
  orderId: string;
  orderOccurredAt: Date;
  bookingId: string | null;
  bookingStartAt: Date | null;
  titles: string[];
}
