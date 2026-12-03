import { Prisma } from '@prisma/client';
import regularExpressions from '../regular-expressions.js';

const SCALE = 2;

export class MoneyUtils {
  static decimal(
    value: Prisma.Decimal | string | number | null | undefined,
  ): Prisma.Decimal {
    return new Prisma.Decimal(value ?? 0);
  }

  /**
   * Canonical 2dp string when the input has at most 2 fractional digits.
   * A longer fractional part is returned unchanged so validation can reject it.
   */
  static canonical(value: unknown): unknown {
    if (value == null || value === '') return value;
    const raw =
      typeof value === 'number'
        ? Number.isFinite(value)
          ? value.toString()
          : null
        : typeof value === 'string'
          ? value.trim()
          : null;
    if (raw == null || !regularExpressions.decimalToken.test(raw)) return value;
    const amount = new Prisma.Decimal(raw);
    if (amount.decimalPlaces() > SCALE) return value;
    return amount.toFixed(SCALE);
  }

  /** Half-up to currency scale. Used once, when a calculation becomes a stored amount. */
  static quantize(
    value: Prisma.Decimal | string | number | null | undefined,
  ): Prisma.Decimal {
    return MoneyUtils.decimal(value).toDecimalPlaces(
      SCALE,
      Prisma.Decimal.ROUND_HALF_UP,
    );
  }

  /** Fixed-scale string for an amount that is already at currency scale. */
  static format(
    value: Prisma.Decimal | string | number | null | undefined,
  ): string {
    return MoneyUtils.decimal(value).toFixed(SCALE);
  }

  /**
   * Exact integer minor units (1/100) of an amount at currency scale, for integer price
   * calculations. Throws when the amount has more fractional digits or is not a safe integer.
   */
  static toMinor(value: Prisma.Decimal | string): number {
    const amount = new Prisma.Decimal(value);
    if (amount.decimalPlaces() > SCALE)
      throw new RangeError(`Amount ${amount.toString()} exceeds currency scale`);
    const minor = amount.mul(10 ** SCALE).toNumber();
    if (!Number.isSafeInteger(minor))
      throw new RangeError(`Amount ${amount.toString()} is out of range`);
    return minor;
  }

  /** Amount at currency scale from integer minor units. */
  static fromMinor(minor: number): Prisma.Decimal {
    if (!Number.isSafeInteger(minor))
      throw new RangeError(`Minor units ${minor} are not a safe integer`);
    return new Prisma.Decimal(minor).div(10 ** SCALE);
  }

  static allocateCumulative(
    total: Prisma.Decimal,
    totalQuantity: Prisma.Decimal,
    quantity: Prisma.Decimal,
    allocatedQuantity: Prisma.Decimal,
    allocatedAmount: Prisma.Decimal,
  ): Prisma.Decimal {
    const target = MoneyUtils.quantize(
      total.mul(allocatedQuantity.plus(quantity)).div(totalQuantity),
    );
    return Prisma.Decimal.max(
      0,
      Prisma.Decimal.min(
        total.minus(allocatedAmount),
        target.minus(allocatedAmount),
      ),
    );
  }

  /**
   * As allocateCumulative, but the cumulative target is rounded down: each part gets its share
   * rounded down and the part that completes the total takes the remainder (3 x 1 of 10.00 -
   * 3.33, 3.33, 3.34).
   */
  static allocateCumulativeDown(
    total: Prisma.Decimal,
    totalQuantity: Prisma.Decimal,
    quantity: Prisma.Decimal,
    allocatedQuantity: Prisma.Decimal,
    allocatedAmount: Prisma.Decimal,
  ): Prisma.Decimal {
    const target = total
      .mul(allocatedQuantity.plus(quantity))
      .div(totalQuantity)
      .toDecimalPlaces(SCALE, Prisma.Decimal.ROUND_DOWN);
    return Prisma.Decimal.max(
      0,
      Prisma.Decimal.min(
        total.minus(allocatedAmount),
        target.minus(allocatedAmount),
      ),
    );
  }

  /**
   * ru-RU currency label with two fractional digits: `1 500,50 BYN`. For staff-facing text.
   * `amount` is a decimal string and is not parsed with Number().
   */
  static formatCurrency(amount: string, currency: string): string {
    return MoneyUtils.currencyLabel(amount, currency, false);
  }

  /**
   * ru-RU currency label for texts to clients: a whole amount has no fraction (`45 BYN`), any
   * other has two digits (`45,50 BYN`). `amount` is a decimal string and is not parsed with Number().
   */
  static formatCurrencyShort(amount: string, currency: string): string {
    return MoneyUtils.currencyLabel(amount, currency, true);
  }

  private static currencyLabel(
    amount: string,
    currency: string,
    dropWholeFraction: boolean,
  ): string {
    const unsigned = amount.startsWith('-') ? amount.slice(1) : amount;
    const [intRaw, fracRaw = ''] = unsigned.split('.');
    const fraction =
      fracRaw.length >= SCALE
        ? fracRaw.slice(0, SCALE)
        : fracRaw.padEnd(SCALE, '0');
    const whole = dropWholeFraction && /^0*$/.test(fraction);
    const negative = amount.startsWith('-') && !(whole && /^0*$/.test(intRaw));
    const digits = whole ? 0 : SCALE;
    const formatter = new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    const group =
      formatter.formatToParts(1000).find((part) => part.type === 'group')
        ?.value ?? '';
    const grouped = group
      ? intRaw.replace(/\B(?=(\d{3})+(?!\d))/g, group)
      : intRaw;
    return formatter
      .formatToParts(negative ? -1 : 1)
      .map((part) => {
        if (part.type === 'integer') return grouped;
        if (part.type === 'fraction') return fraction;
        return part.value;
      })
      .join('');
  }
}
