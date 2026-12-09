import { Prisma } from '@prisma/client';
import { ClientVisitTotalsRow } from '../../../bookings/interfaces/client-visit-totals-row.interface.js';
import { ProductSalesClientRow } from '../../../orders/aggregates/interfaces/product-sales-client-row.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';

export interface TopClient {
  clientId: string;
  firstName: string;
  lastName: string;
  visits: number;
  amount: Prisma.Decimal;
  lastVisitAt: Date;
}

/**
 * The clients who spent the most in the period: visits plus product sales. Clients who only bought products
 * have no visit in the period and are left out; so are sales of certificates and abonements (they are not here).
 */
export function topClients(
  visits: readonly ClientVisitTotalsRow[],
  products: readonly ProductSalesClientRow[],
  limit: number,
): TopClient[] {
  const bought = new Map(products.map((row) => [row.clientId, row.revenue]));
  return visits
    .map((row) => ({
      clientId: row.clientId,
      firstName: row.firstName,
      lastName: row.lastName,
      visits: row.visits,
      amount: row.revenue.plus(bought.get(row.clientId) ?? MoneyUtils.decimal(0)),
      lastVisitAt: row.lastVisitAt,
    }))
    .sort(
      (a, b) =>
        b.amount.comparedTo(a.amount) || b.visits - a.visits || a.clientId.localeCompare(b.clientId),
    )
    .slice(0, limit);
}
