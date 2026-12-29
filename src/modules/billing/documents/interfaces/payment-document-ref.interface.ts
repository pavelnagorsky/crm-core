import { PaymentDocumentKind } from '@prisma/client';

/** A document a payment has a right to, whether its file exists yet or not. */
export interface PaymentDocumentRef {
  kind: PaymentDocumentKind;
  /** The payment, the refund or the movement of money it is about. */
  subjectId: string;
  number: string;
  issuedAt: Date;
}
