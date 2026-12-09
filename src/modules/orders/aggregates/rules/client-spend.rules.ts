import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientVisitRow } from '../../../bookings/interfaces/client-visit-row.interface.js';
import { ClientOrderRow } from '../interfaces/client-order-row.interface.js';
import { ClientMoneyDocument } from '../interfaces/client-money-document.interface.js';
import { ClientSpendStats } from '../interfaces/client-spend-stats.interface.js';
import { ClientSpendTotal } from '../interfaces/client-spend-total.interface.js';

function sum(values: Iterable<Prisma.Decimal>): Prisma.Decimal {
  let total = MoneyUtils.decimal(0);
  for (const value of values) total = total.plus(value);
  return total;
}

/**
 * The visit's service amount and its order's product amount form one money document. Standalone
 * sales contribute products only. Certificate and abonement lines are intentionally excluded.
 */
export function buildClientSpendDocuments(
  visits: readonly ClientVisitRow[],
  visitOrders: readonly ClientOrderRow[],
  sales: readonly ClientOrderRow[],
  currencyByLocation: ReadonlyMap<string, string>,
): ClientMoneyDocument[] {
  const zero = MoneyUtils.decimal(0);
  const orderByBooking = new Map(
    visitOrders.flatMap((order) =>
      order.bookingId ? [[order.bookingId, order] as const] : [],
    ),
  );
  const documents: ClientMoneyDocument[] = [];

  for (const visit of visits) {
    const currency = currencyByLocation.get(visit.locationId);
    if (!currency) continue;
    const order = orderByBooking.get(visit.bookingId);
    documents.push({
      isVisit: true,
      locationId: visit.locationId,
      currency,
      at: visit.startAt,
      services: visit.services,
      products: order?.products ?? zero,
      discount: visit.discount.plus(order?.discount ?? zero),
      returns: order?.returns ?? zero,
      returnedLines: order?.returnedLines ?? 0,
    });
  }

  for (const sale of sales) {
    const currency = currencyByLocation.get(sale.locationId);
    if (!currency) continue;
    documents.push({
      isVisit: false,
      locationId: sale.locationId,
      currency,
      at: sale.occurredAt,
      services: zero,
      products: sale.products,
      discount: sale.discount,
      returns: sale.returns,
      returnedLines: sale.returnedLines,
    });
  }

  return documents;
}

/** Amount due of a visit or sale after product returns. */
export function clientDocumentDue(document: ClientMoneyDocument): Prisma.Decimal {
  return document.services.plus(document.products);
}

/** Money of the documents per currency. Currency totals are never combined. */
export function clientSpendStats(
  documents: readonly ClientMoneyDocument[],
): ClientSpendStats[] {
  const byCurrency = new Map<string, ClientMoneyDocument[]>();
  for (const document of documents) {
    const group = byCurrency.get(document.currency);
    if (group) group.push(document);
    else byCurrency.set(document.currency, [document]);
  }
  return [...byCurrency]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, group]) => {
      const visits = group.filter((document) => document.isVisit);
      const services = sum(group.map((document) => document.services));
      const products = sum(group.map((document) => document.products));
      const visitProducts = sum(visits.map((document) => document.products));
      return {
        currency,
        total: services.plus(products),
        services,
        products,
        averageVisit: visits.length
          ? MoneyUtils.quantize(services.plus(visitProducts).div(visits.length))
          : null,
        discounts: sum(group.map((document) => document.discount)),
        discountedVisits: visits.filter((document) => document.discount.gt(0))
          .length,
        discountedSales: group.filter(
          (document) => !document.isVisit && document.discount.gt(0),
        ).length,
        returns: sum(group.map((document) => document.returns)),
        returnsCount: group.reduce(
          (count, document) => count + document.returnedLines,
          0,
        ),
      };
    });
}

export function clientSpendTotals(
  documents: readonly ClientMoneyDocument[],
): ClientSpendTotal[] {
  const totals = new Map<string, Prisma.Decimal>();
  for (const document of documents) {
    totals.set(
      document.currency,
      (totals.get(document.currency) ?? MoneyUtils.decimal(0)).plus(
        clientDocumentDue(document),
      ),
    );
  }
  return [...totals]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, total]) => ({ currency, total }));
}
