/** What a list of another module shows about an order: its number, client and visit. */
export interface OrderCaption {
  orderId: string;
  number: number;
  /** The visit the order belongs to; null for a sale without a visit. */
  bookingId: string | null;
  clientName: string | null;
  voided: boolean;
}
