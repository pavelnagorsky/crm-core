import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientVisitRow } from '../../../bookings/interfaces/client-visit-row.interface.js';
import { ClientOrderRow } from '../../../orders/aggregates/interfaces/client-order-row.interface.js';
import { ClientMoneyDocument } from '../interfaces/client-money-document.interface.js';

/**
 * The visits and sales of the client as money documents. A visit takes the products of its
 * order, a sale only its products. Documents of a location with no known currency are left out.
 */
export function buildMoneyDocuments(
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
      orderId: order?.orderId ?? null,
      locationId: visit.locationId,
      currency,
      at: visit.startAt,
      services: visit.services,
      products: order?.products ?? zero,
      discount: visit.discount.plus(order?.discount ?? zero),
      returns: order?.returns ?? zero,
      returnedLines: order?.returnedLines ?? 0,
      unpaid: zero,
    });
  }
  for (const sale of sales) {
    const currency = currencyByLocation.get(sale.locationId);
    if (!currency) continue;
    documents.push({
      isVisit: false,
      orderId: sale.orderId,
      locationId: sale.locationId,
      currency,
      at: sale.occurredAt,
      services: zero,
      products: sale.products,
      discount: sale.discount,
      returns: sale.returns,
      returnedLines: sale.returnedLines,
      unpaid: zero,
    });
  }
  return documents;
}

/** Amount due of a document: the services of the visit and the products net of returns. */
export function documentDue(document: ClientMoneyDocument): Prisma.Decimal {
  return document.services.plus(document.products);
}
