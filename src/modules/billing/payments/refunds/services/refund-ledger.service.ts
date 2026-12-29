import { Injectable, NotFoundException } from '@nestjs/common';
import {
  PaymentRefund,
  PaymentRefundReason,
  PaymentRefundState,
  Prisma,
  ProviderTransaction,
} from '@prisma/client';
import { DatabaseService } from '../../../../../database/database.service.js';
import { PaymentMoneyCalculator } from '../../../compute/payment-money.calculator.js';
import { PAYMENT_MONEY_INCLUDE } from '../../../constants/payment-money-include.js';
import { PaymentWithMoney } from '../../../interfaces/payment-with-money.interface.js';
import { TAKEN_BACK_KINDS } from '../../../rules/unresolved-money.rules.js';
import { RefundableMoney } from '../interfaces/refundable-money.interface.js';

type Tx = Prisma.TransactionClient;

/** Owns the reads of PaymentRefund: what was returned and what is left. */
@Injectable()
export class RefundLedgerService {
  constructor(private readonly db: DatabaseService) {}

  findByKey(
    idempotencyKey: string,
    tx: Tx = this.db,
  ): Promise<PaymentRefund | null> {
    return tx.paymentRefund.findUnique({ where: { idempotencyKey } });
  }

  findByOperation(
    operationId: string,
    tx: Tx = this.db,
  ): Promise<PaymentRefund | null> {
    return tx.paymentRefund.findUnique({ where: { operationId } });
  }

  findById(id: string, tx: Tx = this.db): Promise<PaymentRefund> {
    return tx.paymentRefund.findUniqueOrThrow({ where: { id } });
  }

  async hasPending(paymentId: string, tx: Tx): Promise<boolean> {
    const count = await tx.paymentRefund.count({
      where: { paymentId, state: PaymentRefundState.PENDING },
    });
    return count > 0;
  }

  /** The money that has bought what the payment was for. */
  async moneyOf(paymentId: string, tx: Tx = this.db): Promise<RefundableMoney> {
    return PaymentMoneyCalculator.of(await this.withMoney(paymentId, tx));
  }

  async moneyOfTransaction(
    transaction: ProviderTransaction,
    tx: Tx = this.db,
  ): Promise<RefundableMoney> {
    return PaymentMoneyCalculator.ofTransaction(
      await this.withMoney(transaction.paymentId, tx),
      transaction,
    );
  }

  async findTransaction(
    id: string,
    tx: Tx = this.db,
  ): Promise<ProviderTransaction> {
    const transaction = await tx.providerTransaction.findUnique({
      where: { id },
    });
    if (!transaction) throw new NotFoundException('Transaction not found');
    return transaction;
  }

  /** The movement back of this money that nobody has put in order yet. */
  findUnresolved(
    { providerCode, providerAccount, uid }: ProviderTransaction,
    amount: Prisma.Decimal,
    tx: Tx,
  ): Promise<ProviderTransaction | null> {
    return tx.providerTransaction.findFirst({
      where: {
        providerCode,
        providerAccount,
        parentUid: uid,
        kind: { in: TAKEN_BACK_KINDS },
        amount,
        resolution: null,
        refund: null,
      },
      orderBy: { occurredAt: 'asc' },
    });
  }

  async uidOf(transactionId: string, tx: Tx = this.db): Promise<string> {
    const { uid } = await tx.providerTransaction.findUniqueOrThrow({
      where: { id: transactionId },
      select: { uid: true },
    });
    return uid;
  }

  /** News about money that went back past us, already written down by an administrator. */
  async claimRecorded(row: ProviderTransaction, tx: Tx): Promise<boolean> {
    const recorded = await tx.paymentRefund.findFirst({
      where: {
        paymentId: row.paymentId,
        reason: PaymentRefundReason.OUTSIDE,
        refundTransactionId: null,
        transaction: {
          providerCode: row.providerCode,
          providerAccount: row.providerAccount,
          uid: row.parentUid ?? '',
        },
        amount: row.amount,
        currency: row.currency,
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!recorded) return false;
    await tx.paymentRefund.update({
      where: { id: recorded.id },
      data: { refundTransactionId: row.id },
    });
    return true;
  }

  private withMoney(paymentId: string, tx: Tx): Promise<PaymentWithMoney> {
    return tx.subscriptionPayment.findUniqueOrThrow({
      where: { id: paymentId },
      include: PAYMENT_MONEY_INCLUDE,
    });
  }
}
