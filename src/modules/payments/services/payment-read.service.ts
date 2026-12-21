import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { PaymentType } from '../enums/payment-type.enum.js';
import { OrderPaymentTotals } from '../interfaces/order-payment-totals.interface.js';
import { PaymentOperationWithPayments } from '../interfaces/payment-operation-with-payments.interface.js';
import { RefundSplitPreview } from '../interfaces/refund-split-preview.interface.js';
import { paymentTotals } from '../rules/payment-state.rules.js';
import { refundSplit } from '../rules/refund-split.rules.js';

@Injectable()
export class PaymentReadService {
  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  /**
   * Active journal of each order, keyed by order id. Orders without active records are
   * absent. Voided records and fully voided operations are left out. Certificate records come
   * with the codes of their certificates.
   */
  async totalsByOrders(
    orderIds: readonly string[],
    client: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, OrderPaymentTotals>> {
    const ids = [...new Set(orderIds)];
    if (ids.length === 0) return new Map();
    const operations = await client.paymentOperation.findMany({
      where: {
        orderId: { in: ids },
        payments: { some: { voidedAt: null } },
      },
      include: {
        payments: {
          where: { voidedAt: null },
          orderBy: [{ method: 'asc' }, { id: 'asc' }],
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const codes = await this.loyalty.certificateCodes(
      operations.flatMap((operation) =>
        operation.payments.flatMap((payment) =>
          payment.accountId ? [payment.accountId] : [],
        ),
      ),
      client,
    );
    const byOrder = new Map<string, PaymentOperationWithPayments[]>();
    for (const operation of operations) {
      const list = byOrder.get(operation.orderId);
      if (list) list.push(operation);
      else byOrder.set(operation.orderId, [operation]);
    }
    const result = new Map<string, OrderPaymentTotals>();
    for (const [orderId, list] of byOrder) {
      const records = list.flatMap((operation) => operation.payments);
      result.set(orderId, {
        orderId,
        ...paymentTotals(records),
        payment:
          list.find((operation) => operation.type === PaymentType.PAYMENT) ??
          null,
        refunds: list.filter(
          (operation) => operation.type === PaymentType.REFUND,
        ),
        certificateCodes: new Map(
          records.flatMap((record) => {
            const code = record.accountId && codes.get(record.accountId);
            return code ? [[record.accountId!, code] as const] : [];
          }),
        ),
      });
    }
    return result;
  }

  /** How a refund of `amount` would go back now, by the same rule as the refund itself. */
  async refundSplit(
    orderId: string,
    amount: Prisma.Decimal,
    client: Prisma.TransactionClient = this.db,
  ): Promise<RefundSplitPreview> {
    const records = await client.payment.findMany({
      where: { orderId, voidedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const split = refundSplit(records, amount);
    const certificateCodes = await this.loyalty.certificateCodes(
      split.parts.flatMap((part) => (part.accountId ? [part.accountId] : [])),
      client,
    );
    return { ...split, certificateCodes };
  }
}
