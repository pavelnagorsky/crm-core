import { Prisma } from '@prisma/client';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentStatus } from '../enums/payment-status.enum.js';

/** Payment marks of a visit or a sale as the lists show them. */
export interface PaymentSummary {
  status: PaymentStatus;
  /** Methods of the active payment: certificate, bonus, cash, card. */
  methods: PaymentMethod[];
  /**
   * Marked cash, card and certificate net of refunds (the journal's paid amount). Metadata
   * for cash register reconciliation, not a debt.
   */
  paidAmount: Prisma.Decimal;
}
