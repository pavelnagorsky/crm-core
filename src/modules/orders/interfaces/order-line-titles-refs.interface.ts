/** Which orders to read line titles of: visit orders by their booking, sales by their id. */
export interface OrderLineTitlesRefs {
  bookingIds: readonly string[];
  orderIds: readonly string[];
}
