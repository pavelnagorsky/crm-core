import { Injectable, NotFoundException } from '@nestjs/common';
import {
  PaymentRefundReason,
  PaymentRefundState,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { keysetWhere } from '../../../../shared/database/pagination/keyset-where.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaymentMoneyCalculator } from '../../compute/payment-money.calculator.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PAYMENT_MONEY_INCLUDE } from '../../constants/payment-money-include.js';
import { SubscriptionPaymentsRequestDto } from '../../dto/subscription-payments-request.dto.js';
import { OpenPayment } from '../../interfaces/open-payment.interface.js';
import { OpenPaymentsTotal } from '../../interfaces/open-payments-total.interface.js';
import { PageWindow } from '../../interfaces/page-window.interface.js';
import { PaymentFilter } from '../../interfaces/payment-filter.interface.js';
import { PaymentSort } from '../../interfaces/payment-sort.interface.js';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { PaymentWithPlan } from '../../interfaces/payment-with-plan.interface.js';
import { ReceivedMonthTotal } from '../../interfaces/received-month-total.interface.js';
import { ReceivedScope } from '../../interfaces/received-scope.interface.js';
import { ReceivedTotal } from '../../interfaces/received-total.interface.js';
import { TroubledPayment } from '../../interfaces/troubled-payment.interface.js';
import { AWAITS_MANAGER_WHERE } from '../../rules/awaits-manager.rules.js';
import {
  paymentOrder,
  paymentWhere,
} from '../../rules/payment-filter.rules.js';
import {
  keptMoneySql,
  monthSql,
  movedMoneySql,
  receivedSql,
} from '../../rules/received-payments.sql.js';
import { LOST_CHARGE_WHERE } from '../../rules/lost-charge.rules.js';
import { UNRESOLVED_MONEY_WHERE } from '../../rules/unresolved-money.rules.js';

type Tx = Prisma.TransactionClient;

/**
 * Owns SubscriptionPayment reads. Changes: PaymentRequestService (opens and closes), PaymentCompletionService (makes it
 * PAID), ManualPaymentService (created PAID by an administrator).
 */
@Injectable()
export class SubscriptionPaymentService {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: string, tx: Tx = this.db): Promise<SubscriptionPayment> {
    const payment = await tx.subscriptionPayment.findUnique({
      where: { id },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  /** With what decides whether its plan may still be paid by an old request. */
  async findWithPlan(id: string, tx: Tx = this.db): Promise<PaymentWithPlan> {
    const payment = await tx.subscriptionPayment.findUnique({
      where: { id },
      include: { plan: { select: { pricingMode: true } } },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  async findWithMoney(id: string): Promise<PaymentWithMoney> {
    const payment = await this.db.subscriptionPayment.findUnique({
      where: { id },
      include: PAYMENT_MONEY_INCLUDE,
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  /**
   * Payments with money nobody has decided about, with a last refund the provider has refused or with a charge whose end
   * it does not tell.
   */
  async findTroubled(): Promise<TroubledPayment[]> {
    const rows = await this.db.subscriptionPayment.findMany({
      where: {
        OR: [
          { transactions: { some: UNRESOLVED_MONEY_WHERE } },
          { refunds: { some: { state: PaymentRefundState.DECLINED } } },
          { operations: { some: LOST_CHARGE_WHERE } },
        ],
      },
      include: {
        ...PAYMENT_MONEY_INCLUDE,
        operations: { where: LOST_CHARGE_WHERE, take: 1 },
      },
      orderBy: OLDEST_FIRST,
    });
    return rows.flatMap((row) => {
      const unresolved = PaymentMoneyCalculator.unresolved(row);
      const last = row.refunds.at(-1);
      const isDecided = row.transactions.some(
        ({ id, resolution }) =>
          last?.reason === PaymentRefundReason.NOT_APPLIED &&
          id === last.transactionId &&
          resolution,
      );
      const declinedRefund =
        last?.state === PaymentRefundState.DECLINED && !isDecided ? last : null;
      const lostCharge = row.operations.at(0) ?? null;
      return unresolved.length || declinedRefund || lostCharge
        ? [
            {
              payment: openPayment(row),
              unresolved,
              declinedRefund,
              lostCharge,
            },
          ]
        : [];
    });
  }

  /** A payment of this brand only; another brand's id is "not found". */
  async findForBrand(
    brandId: string,
    id: string,
  ): Promise<SubscriptionPayment> {
    const payment = await this.db.subscriptionPayment.findFirst({
      where: { id, brandId },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  /** Everything open for a purpose: the request of the business and what is begun by links. */
  findAllPending(
    where: Pick<
      Prisma.SubscriptionPaymentWhereInput,
      'brandId' | 'purpose' | 'linkId'
    >,
    tx: Tx = this.db,
  ): Promise<SubscriptionPayment[]> {
    return tx.subscriptionPayment.findMany({
      where: { ...where, status: SubscriptionPaymentStatus.PENDING },
    });
  }

  /** The open payments whose money would buy the same. Services of ours are apart from each other. */
  findRivals(
    {
      brandId,
      purpose,
      linkId,
    }: Pick<SubscriptionPayment, 'brandId' | 'purpose' | 'linkId'>,
    tx: Tx,
  ): Promise<SubscriptionPayment[]> {
    return this.findAllPending(
      purpose === SubscriptionPaymentPurpose.OTHER
        ? { brandId, purpose, linkId }
        : { brandId, purpose },
      tx,
    );
  }

  /** The open request of the business itself, not of a link: the plan and the AI may have one each. */
  findPendingByBrand(
    brandId: string,
    purpose: SubscriptionPaymentPurpose,
    tx: Tx = this.db,
  ): Promise<SubscriptionPayment | null> {
    return tx.subscriptionPayment.findFirst({
      where: {
        brandId,
        purpose,
        linkId: null,
        status: SubscriptionPaymentStatus.PENDING,
      },
    });
  }

  /** Requests a manager has to act on, for the plan and for the AI, the oldest first. */
  async findPending(brandIds: string[]): Promise<OpenPayment[]> {
    const rows = await this.db.subscriptionPayment.findMany({
      where: {
        brandId: { in: brandIds },
        ...AWAITS_MANAGER_WHERE,
      },
      orderBy: OLDEST_FIRST,
    });
    return rows.map(openPayment);
  }

  /**
   * Every open request to a manager and every expired one that is still the last word for its purpose: no newer request
   * and no money after it. An online payment nobody finished is not a word. The oldest first.
   */
  async findUnsettled(): Promise<OpenPayment[]> {
    const ids = await this.db.$queryRaw<{ id: string }[]>`
      SELECT p."id" FROM "SubscriptionPayment" p
      WHERE p."source" = 'MANUAL' AND (p."status" = 'PENDING' OR (
        p."status" = 'EXPIRED' AND NOT EXISTS (
          SELECT 1 FROM "SubscriptionPayment" later
          WHERE later."subscriptionId" = p."subscriptionId"
            AND later."purpose" = p."purpose"
            AND later."id" <> p."id"
            AND (later."source" = 'MANUAL' OR (later."source" = 'ONLINE' AND later."status" = 'PAID'))
            AND (later."createdAt" > p."createdAt" OR later."confirmedAt" > p."createdAt")
        )
      ))`;
    if (!ids.length) return [];
    const rows = await this.db.subscriptionPayment.findMany({
      where: { id: { in: ids.map(({ id }) => id) } },
      orderBy: OLDEST_FIRST,
    });
    return rows.map(openPayment);
  }

  async findManyByNumber(number: number, take: number): Promise<OpenPayment[]> {
    const rows = await this.db.subscriptionPayment.findMany({
      where: { number },
      take,
    });
    return rows.map(openPayment);
  }

  /**
   * Money that came in the period less what went back in it, by currency and purpose; the days given for free are not in
   * it.
   */
  async receivedTotals(
    from: Date,
    to: Date,
    exceptBrandIds: string[] = [],
    knownAt = new Date(),
  ): Promise<ReceivedTotal[]> {
    return this.db.$queryRaw<ReceivedTotal[]>`
      SELECT m."currency", m."purpose", sum(m."amount") AS "amount", sum(m."payments")::int AS "count"
      FROM (${movedMoneySql({ from, to, knownAt, exceptBrandIds })}) m
      GROUP BY 1, 2
      ORDER BY 1, 2`;
  }

  /** The money of `receivedTotals` by calendar month of the zone; a month without any is absent. */
  async receivedByMonth(scope: ReceivedScope): Promise<ReceivedMonthTotal[]> {
    return this.db.$queryRaw<ReceivedMonthTotal[]>`
      SELECT ${monthSql(Prisma.sql`m."at"`, scope)} AS "month", m."currency", m."purpose",
             sum(m."amount") AS "amount", sum(m."payments")::int AS "count"
      FROM (${movedMoneySql(scope)}) m
      GROUP BY 1, 2, 3
      ORDER BY 1, 2, 3`;
  }

  /** The payments `receivedByMonth` counted, of one month (`yyyy-MM`) or of all, the newest first. */
  async receivedPage(
    scope: ReceivedScope,
    month: string | undefined,
    { skip, take }: Required<PageWindow>,
  ): Promise<PaginatedResult<PaymentWithMoney>> {
    const where = month
      ? Prisma.sql`${receivedSql(scope)} AND ${monthSql(Prisma.sql`p."paidAt"`, scope)} = ${month}`
      : receivedSql(scope);
    const [ids, [{ count }]] = await Promise.all([
      this.db.$queryRaw<{ id: string }[]>`
        SELECT p."id" FROM "SubscriptionPayment" p WHERE ${where}
        ORDER BY p."paidAt" DESC, p."id" DESC LIMIT ${take} OFFSET ${skip}`,
      this.db.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS "count" FROM "SubscriptionPayment" p WHERE ${where}`,
    ]);
    const items = await this.db.subscriptionPayment.findMany({
      where: { id: { in: ids.map(({ id }) => id) } },
      include: PAYMENT_MONEY_INCLUDE,
      orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
    });
    return { items, totalItems: count };
  }

  /**
   * How many times a business has paid for a month of its plan since it last paid for a year; one that never did is
   * absent. A payment returned in full does not count.
   */
  async monthlyPaymentCounts(brandIds: string[]): Promise<Map<string, number>> {
    if (!brandIds.length) return new Map();
    const rows = await this.db.$queryRaw<{ brandId: string; count: number }[]>`
      SELECT p."brandId", count(*)::int AS "count"
      FROM "SubscriptionPayment" p
      WHERE p."brandId" = ANY(${brandIds}::text[]) AND ${keptMoneySql()}
        AND p."purpose" = 'PLAN' AND p."billingPeriod" = 'MONTH'
        AND NOT EXISTS (
          SELECT 1 FROM "SubscriptionPayment" y
          WHERE y."brandId" = p."brandId" AND ${keptMoneySql(Prisma.sql`y`)}
            AND y."purpose" = 'PLAN' AND y."billingPeriod" = 'YEAR' AND y."paidAt" >= p."paidAt"
        )
      GROUP BY 1`;
    return new Map(rows.map(({ brandId, count }) => [brandId, count]));
  }

  async pendingTotals(): Promise<OpenPaymentsTotal[]> {
    const rows = await this.db.subscriptionPayment.groupBy({
      by: ['currency'],
      where: AWAITS_MANAGER_WHERE,
      _sum: { amount: true },
      _count: { _all: true },
      orderBy: { currency: 'asc' },
    });
    return rows.map(({ currency, _sum, _count }) => ({
      currency,
      amount: MoneyUtils.quantize(_sum.amount ?? 0),
      count: _count._all,
    }));
  }

  findRecentForBrand(
    brandId: string,
    take: number,
    purpose?: SubscriptionPaymentPurpose,
  ): Promise<PaymentWithMoney[]> {
    return this.db.subscriptionPayment.findMany({
      include: PAYMENT_MONEY_INCLUDE,
      where: { brandId, purpose },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  searchForBrand(
    brandId: string,
    dto: SubscriptionPaymentsRequestDto,
  ): Promise<PaginatedResult<PaymentWithMoney>> {
    return this.search({ brandId }, dto, {
      skip: (dto.page - 1) * dto.pageSize,
      take: dto.pageSize,
    });
  }

  async search(
    filter: PaymentFilter,
    sort: PaymentSort,
    window: PageWindow,
  ): Promise<PaginatedResult<PaymentWithMoney>> {
    const where = paymentWhere(filter);
    const [items, totalItems] = await this.db.$transaction([
      this.db.subscriptionPayment.findMany({
        where,
        include: PAYMENT_MONEY_INCLUDE,
        orderBy: paymentOrder(sort),
        ...window,
      }),
      this.db.subscriptionPayment.count({ where }),
    ]);
    return { items, totalItems };
  }

  /** The rows of `search` after `after`, for the export. */
  exportPage(
    filter: PaymentFilter,
    sort: PaymentSort,
    after: SubscriptionPayment | null,
    take: number,
  ): Promise<PaymentWithMoney[]> {
    const where = paymentWhere(filter);
    const orderBy = paymentOrder(sort);
    return this.db.subscriptionPayment.findMany({
      where: after ? { AND: [where, keysetWhere(orderBy, after)] } : where,
      include: PAYMENT_MONEY_INCLUDE,
      orderBy,
      take,
    });
  }
}

const OLDEST_FIRST = [
  { createdAt: 'asc' },
  { id: 'asc' },
] satisfies Prisma.SubscriptionPaymentOrderByWithRelationInput[];

function openPayment(payment: SubscriptionPayment): OpenPayment {
  return {
    id: payment.id,
    displayNumber: PaymentReference.format(payment.number),
    brandId: payment.brandId,
    status: payment.status,
    purpose: payment.purpose,
    planName: payment.planName,
    addonKind: payment.addonKind,
    addonDialogs: payment.addonDialogs,
    billingPeriod: payment.billingPeriod,
    amount: payment.amount,
    currency: payment.currency,
    createdAt: payment.createdAt,
    expiresAt: payment.expiresAt,
    detailsSentAt: payment.detailsSentAt,
  };
}
