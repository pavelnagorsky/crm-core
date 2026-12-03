import { PaymentAuditPart } from './payment-audit-part.interface.js';

/** Order history entry of a money journal write (PAYMENT_* events). Amounts are 2dp strings. */
export interface PaymentAuditPayload {
  operationId: string;
  /** PAYMENT or REFUND. */
  operationType: string;
  bookingId: string | null;
  /** accountId and certificateCode (K7M-4QX2) are set for CERTIFICATE parts, null otherwise. */
  parts: PaymentAuditPart[];
  /** When the money changed hands, ISO. */
  occurredAt: string | null;
  amountDue: string | null;
  currency: string;
  reason: string | null;
  orderReturnId: string | null;
  /** The payment a replacement voided. */
  previousOperationId: string | null;
  previousParts: PaymentAuditPart[] | null;
}
