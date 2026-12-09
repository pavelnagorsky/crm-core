import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientVisitRow } from '../../../bookings/interfaces/client-visit-row.interface.js';
import { ClientOrderRow } from '../interfaces/client-order-row.interface.js';
import {
  buildClientSpendDocuments,
  clientSpendStats,
  clientSpendTotals,
} from './client-spend.rules.js';

function visit(
  overrides: Partial<ClientVisitRow> = {},
): ClientVisitRow {
  return {
    bookingId: 'booking-1',
    locationId: 'location-1',
    startAt: new Date('2026-01-01T10:00:00.000Z'),
    services: MoneyUtils.decimal('100.00'),
    discount: MoneyUtils.decimal('0'),
    ...overrides,
  };
}

function order(overrides: Partial<ClientOrderRow> = {}): ClientOrderRow {
  return {
    orderId: 'order-1',
    bookingId: 'booking-1',
    locationId: 'location-1',
    occurredAt: new Date('2026-01-01T10:00:00.000Z'),
    products: MoneyUtils.decimal('15.00'),
    discount: MoneyUtils.decimal('0'),
    returns: MoneyUtils.decimal('5.00'),
    returnedLines: 1,
    ...overrides,
  };
}

describe('client spend rules', () => {
  it('combines visit services with products net of returns and keeps currencies separate', () => {
    const documents = buildClientSpendDocuments(
      [visit()],
      [order()],
      [
        order({
          orderId: 'sale-1',
          bookingId: null,
          locationId: 'location-2',
          products: MoneyUtils.decimal('30.00'),
          returns: MoneyUtils.decimal('0'),
          returnedLines: 0,
        }),
      ],
      new Map([
        ['location-1', 'BYN'],
        ['location-2', 'USD'],
      ]),
    );

    expect(clientSpendTotals(documents).map((row) => [
      row.currency,
      row.total.toFixed(2),
    ])).toEqual([
      ['BYN', '115.00'],
      ['USD', '30.00'],
    ]);
  });

  it('preserves client-card statistics from the shared documents', () => {
    const documents = buildClientSpendDocuments(
      [visit()],
      [order()],
      [],
      new Map([['location-1', 'BYN']]),
    );

    const [stats] = clientSpendStats(documents);
    expect({
      currency: stats.currency,
      total: stats.total.toFixed(2),
      services: stats.services.toFixed(2),
      products: stats.products.toFixed(2),
      averageVisit: stats.averageVisit?.toFixed(2),
      returns: stats.returns.toFixed(2),
      returnsCount: stats.returnsCount,
    }).toEqual({
      currency: 'BYN',
      total: '115.00',
      services: '100.00',
      products: '15.00',
      averageVisit: '115.00',
      returns: '5.00',
      returnsCount: 1,
    });
  });
});
