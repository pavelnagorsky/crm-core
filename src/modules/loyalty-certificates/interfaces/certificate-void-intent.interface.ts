import { CertificateRefundMethod } from '../enums/certificate-refund-method.enum.js';

/** What identifies a void request for the idempotency check; the key itself is not part of it. */
export interface VoidIntent {
  accountId: string;
  reason: string;
  refund: {
    amount: string;
    method: CertificateRefundMethod;
    occurredAt: string | null;
  } | null;
}
