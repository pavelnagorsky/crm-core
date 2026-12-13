/** Titles of the confirmed lines of orders: visit orders by booking id, every order by order id. */
export interface OrderLineTitles {
  byBooking: Map<string, string[]>;
  byOrder: Map<string, string[]>;
}
