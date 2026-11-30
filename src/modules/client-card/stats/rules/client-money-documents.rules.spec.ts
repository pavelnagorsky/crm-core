import { Prisma } from '@prisma/client';
import { ClientVisitRow } from '../../../bookings/interfaces/client-visit-row.interface.js';
import { ClientOrderRow } from '../../../orders/aggregates/interfaces/client-order-row.interface.js';
import {
  buildMoneyDocuments,
  documentDue,
} from './client-money-documents.rules.js';

const dec = (value: string) => new Prisma.Decimal(value);
const currencies = new Map([
  ['here', 'BYN'],
  ['abroad', 'EUR'],
]);

const visit = (overrides: Partial<ClientVisitRow> = {}): ClientVisitRow => ({
  bookingId: 'booking-1',
  locationId: 'here',
  startAt: new Date('2026-11-10T10:00:00Z'),
  services: dec('100'),
  discount: dec('0'),
  ...overrides,
});

const order = (overrides: Partial<ClientOrderRow> = {}): ClientOrderRow => ({
  orderId: 'order-1',
  bookingId: 'booking-1',
  locationId: 'here',
  occurredAt: new Date('2026-11-10T11:00:00Z'),
  products: dec('20'),
  discount: dec('0'),
  returns: dec('0'),
  returnedLines: 0,
  ...overrides,
});

describe('buildMoneyDocuments', () => {
  it('puts the products of the visit order on the visit', () => {
    const [document] = buildMoneyDocuments(
      [visit({ discount: dec('5') })],
      [order({ discount: dec('2') })],
      [],
      currencies,
    );
    expect(document).toMatchObject({
      isVisit: true,
      orderId: 'order-1',
      currency: 'BYN',
      at: new Date('2026-11-10T10:00:00Z'),
    });
    expect(documentDue(document).toString()).toBe('120');
    expect(document.discount.toString()).toBe('7');
  });

  it('keeps a visit without an order', () => {
    const [document] = buildMoneyDocuments([visit()], [], [], currencies);
    expect(document.orderId).toBeNull();
    expect(documentDue(document).toString()).toBe('100');
  });

  it('takes a sale by its own date with no services', () => {
    const [document] = buildMoneyDocuments(
      [],
      [],
      [
        order({
          orderId: 'sale-1',
          bookingId: null,
          products: dec('25'),
          returns: dec('10'),
          returnedLines: 1,
        }),
      ],
      currencies,
    );
    expect(document).toMatchObject({
      isVisit: false,
      orderId: 'sale-1',
      at: new Date('2026-11-10T11:00:00Z'),
      returnedLines: 1,
    });
    expect(documentDue(document).toString()).toBe('25');
  });

  it('leaves out documents of a location with no known currency', () => {
    expect(
      buildMoneyDocuments(
        [visit({ locationId: 'closed' })],
        [],
        [order({ bookingId: null, locationId: 'closed' })],
        currencies,
      ),
    ).toEqual([]);
  });
});
