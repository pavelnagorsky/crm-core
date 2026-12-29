/** What is returned: a payment that has bought something, or money that has not. */
export type RefundTarget = { paymentId: string } | { transactionId: string };
