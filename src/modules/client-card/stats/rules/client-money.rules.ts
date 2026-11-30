import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientMoneyDocument } from '../interfaces/client-money-document.interface.js';
import { ClientMoneyStats } from '../interfaces/client-money-stats.interface.js';

function sum(values: Iterable<Prisma.Decimal>): Prisma.Decimal {
  let total = MoneyUtils.decimal(0);
  for (const value of values) total = total.plus(value);
  return total;
}

/**
 * Money of the documents per currency, currencies never added together. Visits and sales
 * count with their returns deducted. The average receipt is services and visit products per
 * visit, in whole cents; null without visits in the currency.
 */
export function moneyByCurrency(
  documents: readonly ClientMoneyDocument[],
): ClientMoneyStats[] {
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
        unpaid: sum(group.map((document) => document.unpaid)),
        unpaidCount: group.filter((document) => document.unpaid.gt(0)).length,
      };
    });
}
