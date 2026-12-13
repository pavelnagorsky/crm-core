/** One record of a money journal write in the order history. */
export interface PaymentAuditPart {
  method: string;
  amount: string;
  /** The loyalty account of a CERTIFICATE or BONUS part; null for cash and card. */
  accountId: string | null;
  /** Its code with the hyphen; null for cash and card. */
  certificateCode: string | null;
}
