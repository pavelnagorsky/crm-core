import { Prisma } from '@prisma/client';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentStatus } from '../enums/payment-status.enum.js';

/** Payment of a visit or a sale as the lists show it. */
export interface PaymentSummary {
  status: PaymentStatus;
  /** Methods of the active payment: certificate, cash, card. */
  methods: PaymentMethod[];
  /** Still to be paid; non-zero only for NOT_SPECIFIED and UNDERPAID. */
  unpaid: Prisma.Decimal;
}
