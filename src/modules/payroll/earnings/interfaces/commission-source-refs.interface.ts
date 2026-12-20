/** What a commission row links to. */
export interface CommissionSourceRefs {
  bookingId?: string | null;
  bookingItemId?: string | null;
  orderId?: string | null;
  orderItemId?: string | null;
  groupSessionId?: string | null;
}
