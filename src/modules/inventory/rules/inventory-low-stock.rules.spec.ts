import { Prisma } from '@prisma/client';
import { fellToMinimum } from './inventory-low-stock.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

describe('fellToMinimum', () => {
  it('announces the drop to the minimum and below it', () => {
    expect(fellToMinimum(d('6'), d('5'), d('5'))).toBe(true);
    expect(fellToMinimum(d('6'), d('2'), d('5'))).toBe(true);
  });

  it('stays quiet while the stock is already low', () => {
    expect(fellToMinimum(d('5'), d('4'), d('5'))).toBe(false);
    expect(fellToMinimum(d('3'), d('0'), d('5'))).toBe(false);
  });

  it('stays quiet above the minimum and when the stock grows', () => {
    expect(fellToMinimum(d('9'), d('6'), d('5'))).toBe(false);
    expect(fellToMinimum(d('2'), d('8'), d('5'))).toBe(false);
  });

  it('announces a product without a minimum when it runs out', () => {
    expect(fellToMinimum(d('1'), d('0'), d('0'))).toBe(true);
    expect(fellToMinimum(d('0'), d('-1'), d('0'))).toBe(false);
  });

  it('works with fractional stock', () => {
    expect(fellToMinimum(d('0.600'), d('0.450'), d('0.500'))).toBe(true);
  });
});
