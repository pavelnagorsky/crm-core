import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { RevenueSaleType } from '../enums/revenue-sale-type.enum.js';
import { avgCheck, revenue, revenueByKind } from './revenue-definition.js';

const money = (value: string) => MoneyUtils.decimal(value);

describe('revenue definition', () => {
  it('adds service, product and loyalty revenue', () => {
    expect(
      revenue(money('100.00'), money('50.00'), money('20.00')).toFixed(2),
    ).toBe('170.00');
  });

  it('uses completed visits as the average-check denominator', () => {
    expect(avgCheck(money('250.00'), 2).toFixed(2)).toBe('125.00');
    expect(avgCheck(money('250.00'), 0).toFixed(2)).toBe('0.00');
  });

  it('shows loyalty sales separately and reconciles the breakdown to total revenue', () => {
    const services = money('100.00');
    const products = money('50.00');
    const loyaltyAdjustment = money('70.00');
    const rows = revenueByKind(
      services,
      products,
      money('60.00'),
      money('20.00'),
      loyaltyAdjustment,
    );
    const total = rows.reduce((sum, row) => sum.plus(row.revenue), money('0'));

    expect(rows.map((row) => row.kind)).toEqual([
      RevenueSaleType.SERVICE,
      RevenueSaleType.PRODUCT,
      RevenueSaleType.CERTIFICATE,
      RevenueSaleType.ABONEMENT,
    ]);
    expect(total.toFixed(2)).toBe(
      revenue(services, products, loyaltyAdjustment).toFixed(2),
    );
    expect(rows[2].revenue.toFixed(2)).toBe('60.00');
    expect(rows[3].revenue.toFixed(2)).toBe('20.00');
  });
});
