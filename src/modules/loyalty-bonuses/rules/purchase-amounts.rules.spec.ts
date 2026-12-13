import { LoyaltyPurchaseSource, Prisma } from '@prisma/client';
import { PurchaseSource } from '../interfaces/purchase-source.interface.js';
import { moneyShare, purchaseAmounts } from './purchase-amounts.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

function source(overrides: Partial<PurchaseSource> = {}): PurchaseSource {
  return {
    source: LoyaltyPurchaseSource.BOOKING,
    bookingId: 'v',
    orderId: null,
    clientId: 'c',
    locationId: 'l',
    occurredAt: new Date(0),
    live: true,
    services: d('47.50'),
    prepaid: d('0'),
    products: d('30.00'),
    nonMoney: d('40.00'),
    ...overrides,
  };
}

describe('purchaseAmounts', () => {
  it('takes certificates and bonuses off the money (contract example)', () => {
    const amounts = purchaseAmounts(source());
    expect(amounts.active).toBe(true);
    expect(amounts.spendAmount.toFixed(2)).toBe('37.50');
    expect(moneyShare(amounts).toFixed(4)).toBe('0.4839');
  });

  it('puts certificates and abonements of a sale into services and prepaid', () => {
    const amounts = purchaseAmounts(
      source({ services: d('0'), prepaid: d('200'), products: d('0'), nonMoney: d('0') }),
    );
    expect(amounts.servicesAmount.toFixed(2)).toBe('200.00');
    expect(amounts.prepaidAmount.toFixed(2)).toBe('200.00');
    expect(amounts.spendAmount.toFixed(2)).toBe('200.00');
  });

  it('is inactive without a client or when not live, with no money', () => {
    expect(purchaseAmounts(source({ clientId: null })).spendAmount.isZero()).toBe(true);
    const off = purchaseAmounts(source({ live: false }));
    expect(off.active).toBe(false);
    expect(off.spendAmount.isZero()).toBe(true);
  });

  it('never goes below zero', () => {
    expect(
      purchaseAmounts(source({ nonMoney: d('100') })).spendAmount.isZero(),
    ).toBe(true);
  });
});
