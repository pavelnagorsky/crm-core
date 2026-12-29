import { Prisma, SubscriptionPaymentStatus } from '@prisma/client';
import { stableOrderBy } from '../../../shared/database/pagination/stable-order-by.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { SubscriptionPaymentOrderBy } from '../enums/subscription-payment-order-by.enum.js';
import { PaymentFilter } from '../interfaces/payment-filter.interface.js';
import { PaymentSort } from '../interfaces/payment-sort.interface.js';
import { UNRESOLVED_MONEY_WHERE } from './unresolved-money.rules.js';

export function paymentWhere({
  status,
  source,
  purpose,
  brandId,
  from,
  to,
  search,
  unresolvedMoney,
}: PaymentFilter): Prisma.SubscriptionPaymentWhereInput {
  const and: Prisma.SubscriptionPaymentWhereInput[] = [];
  if (from || to) {
    const period = { gte: from, lt: to };
    and.push({
      OR: [
        { status: SubscriptionPaymentStatus.PAID, paidAt: period },
        {
          status: { not: SubscriptionPaymentStatus.PAID },
          createdAt: period,
        },
      ],
    });
  }
  if (search)
    and.push({
      OR: [
        ...(search.number === null ? [] : [{ number: search.number }]),
        { brandId: { in: search.brandIds } },
      ],
    });
  if (unresolvedMoney)
    and.push({ transactions: { some: UNRESOLVED_MONEY_WHERE } });
  return {
    status: status?.length ? { in: status } : undefined,
    source: source?.length ? { in: source } : undefined,
    purpose: purpose?.length ? { in: purpose } : undefined,
    brandId,
    AND: and,
  };
}

/** The newest first; unpaid ones are last by the date of the payment. */
export function paymentOrder({
  orderBy = SubscriptionPaymentOrderBy.CREATED_AT,
  orderDirection = OrderDirection.DESC,
}: PaymentSort) {
  return stableOrderBy<Prisma.SubscriptionPaymentOrderByWithRelationInput>(
    orderBy === SubscriptionPaymentOrderBy.PAID_AT
      ? { paidAt: { sort: orderDirection, nulls: 'last' } }
      : { [orderBy]: orderDirection },
    orderDirection,
  );
}
