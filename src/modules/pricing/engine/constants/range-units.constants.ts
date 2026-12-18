/**
 * Hourly lines are summed in BigInt units: kopecks x minutes x 10000 (docs/resources-rental-tech.md, 5.2).
 * A percent in basis points times an hour price times minutes is a whole number of units, so nothing
 * rounds before the line total.
 */
export const RANGE_BP = 10_000n;
export const RANGE_MINUTES_PER_HOUR = 60n;
/** Units of one kopeck for one hour. */
export const RANGE_UNITS_PER_KOPECK_HOUR = RANGE_BP * RANGE_MINUTES_PER_HOUR;
