import { Prisma } from '@prisma/client';
import { ClientMoneyDocument } from '../interfaces/client-money-document.interface.js';
import { moneyByCurrency } from './client-money.rules.js';

const dec = (value: string) => new Prisma.Decimal(value);

const document = (
  overrides: Partial<ClientMoneyDocument> = {},
): ClientMoneyDocument => ({
  isVisit: true,
  orderId: null,
  locationId: 'here',
  currency: 'BYN',
  at: new Date('2026-11-10T10:00:00Z'),
  services: dec('0'),
  products: dec('0'),
  discount: dec('0'),
  returns: dec('0'),
  returnedLines: 0,
  unpaid: dec('0'),
  ...overrides,
});

describe('moneyByCurrency', () => {
  it('is empty without documents', () => {
    expect(moneyByCurrency([])).toEqual([]);
  });

  it('adds a visit with products and a separate sale with a return', () => {
    const [byn] = moneyByCurrency([
      document({ services: dec('100'), products: dec('20') }),
      document({
        isVisit: false,
        products: dec('25'),
        returns: dec('10'),
        returnedLines: 1,
      }),
    ]);
    expect(byn.total.toString()).toBe('145');
    expect(byn.services.toString()).toBe('100');
    expect(byn.products.toString()).toBe('45');
    // The average receipt counts the visit only: 100 + 20.
    expect(byn.averageVisit?.toString()).toBe('120');
    expect(byn.returns.toString()).toBe('10');
    expect(byn.returnsCount).toBe(1);
  });

  it('rounds the average receipt to the cent, half up', () => {
    const [byn] = moneyByCurrency([
      document({ services: dec('10.00') }),
      document({ services: dec('10.00') }),
      document({ services: dec('10.01') }),
    ]);
    expect(byn.averageVisit?.toFixed(2)).toBe('10.00');
    const [rounded] = moneyByCurrency([
      document({ services: dec('0.01') }),
      document({ services: dec('0.00') }),
    ]);
    expect(rounded.averageVisit?.toFixed(2)).toBe('0.01');
  });

  it('has no average receipt without visits', () => {
    const [byn] = moneyByCurrency([
      document({ isVisit: false, products: dec('30') }),
    ]);
    expect(byn.averageVisit).toBeNull();
    expect(byn.total.toString()).toBe('30');
  });

  it('counts discounted visits and sales apart, returns not deducted', () => {
    const [byn] = moneyByCurrency([
      document({ services: dec('90'), discount: dec('10') }),
      document({ services: dec('50') }),
      document({ isVisit: false, products: dec('30'), discount: dec('5') }),
    ]);
    expect(byn.discounts.toString()).toBe('15');
    expect(byn.discountedVisits).toBe(1);
    expect(byn.discountedSales).toBe(1);
  });

  it('sums what is unpaid and counts the documents', () => {
    const [byn] = moneyByCurrency([
      document({ services: dec('80'), unpaid: dec('80') }),
      document({ services: dec('50'), unpaid: dec('20') }),
      document({ services: dec('60') }),
    ]);
    expect(byn.unpaid.toString()).toBe('100');
    expect(byn.unpaidCount).toBe(2);
  });

  it('keeps currencies apart, sorted by code', () => {
    const rows = moneyByCurrency([
      document({ currency: 'EUR', services: dec('30') }),
      document({ currency: 'BYN', services: dec('100') }),
      document({ currency: 'EUR', services: dec('20') }),
    ]);
    expect(rows.map((row) => [row.currency, row.total.toString()])).toEqual([
      ['BYN', '100'],
      ['EUR', '50'],
    ]);
  });
});
