/** A visit or a sale whose purchase to sync; an order of a visit leads to its visit. */
export type PurchaseRef = { bookingId: string } | { orderId: string };
