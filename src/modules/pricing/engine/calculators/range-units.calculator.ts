import { RANGE_UNITS_PER_KOPECK_HOUR } from '../constants/range-units.constants.js';

/** Integer math of hourly lines (docs/resources-rental-tech.md, 5.2): no float, one rounding per sum. */
export class RangeUnitsCalculator {
  private constructor() {}

  /** Floor division that also holds for negative numbers. */
  static floorDiv(value: bigint, divisor: bigint): bigint {
    const quotient = value / divisor;
    return value % divisor !== 0n && value < 0n !== divisor < 0n
      ? quotient - 1n
      : quotient;
  }

  /** Units as minor units, half up. */
  static toMinor(units: bigint): number {
    return Number(
      RangeUnitsCalculator.floorDiv(
        units + RANGE_UNITS_PER_KOPECK_HOUR / 2n,
        RANGE_UNITS_PER_KOPECK_HOUR,
      ),
    );
  }

  /**
   * Splits `total` minor units between exact parts (units) by the largest remainder: each part
   * gets its floor, the rest goes one kopeck at a time to the biggest remainders (the earlier
   * part on a tie). The parts always add up to `total`; `total` must be within the parts' floors
   * plus their count, which holds when it is a half-up sum of the same values.
   */
  static split(total: number, parts: readonly bigint[]): number[] {
    const floors = parts.map((part) =>
      RangeUnitsCalculator.floorDiv(part, RANGE_UNITS_PER_KOPECK_HOUR),
    );
    let rest = BigInt(total) - floors.reduce((sum, value) => sum + value, 0n);
    if (rest < 0n || rest > BigInt(parts.length))
      throw new RangeError(`Cannot split ${total} between ${parts.length} parts`);
    const remainders = parts.map(
      (part, index) => part - floors[index] * RANGE_UNITS_PER_KOPECK_HOUR,
    );
    const order = parts
      .map((_, index) => index)
      .sort((a, b) =>
        remainders[a] === remainders[b]
          ? a - b
          : remainders[a] > remainders[b]
            ? -1
            : 1,
      );
    for (const index of order) {
      if (rest === 0n) break;
      floors[index] += 1n;
      rest -= 1n;
    }
    return floors.map(Number);
  }

  /** An amount per hour for these minutes, half up, minor units. */
  static perHour(amount: number, minutes: number): number {
    return RangeUnitsCalculator.toMinor(
      BigInt(amount) * BigInt(minutes) * 10_000n,
    );
  }
}
