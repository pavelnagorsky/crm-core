/** A row of the products list as the database returns it. */
export interface ClientProductSqlRow {
  id: string;
  orderId: string;
  locationId: string;
  currency: string;
  occurredAt: Date;
  title: string;
  quantity: string;
  unit: string | null;
  returnedQuantity: string;
  returned: string;
  amount: string;
  bookingId: string | null;
}
