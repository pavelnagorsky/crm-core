import { CompiledRule } from '../compile/compiled-rule.js';
import { LineSegment } from './line-segment.interface.js';

/**
 * A segment of an hourly line priced. Exact sums are BigInt "units": kopecks x minutes x 10000
 * (RANGE_UNITS_PER_KOPECK_HOUR make one kopeck for an hour), so percents and parts of an hour
 * never round before the line total.
 */
export interface SegmentPrice {
  segment: LineSegment;
  /** Base price of an hour on the segment date, minor units. */
  baseHourPrice: number;
  /** Price of an hour with this staff member (personal, level or base), minor units. */
  hourPrice: number;
  /** Extra of an hour for guests over the included ones, minor units; 0 without them. */
  extraHourPrice: number;
  /** Surcharges that apply here, display order. */
  surcharges: CompiledRule[];
  /** Exact surcharge of each rule of `surcharges` over the segment, units. */
  surchargeUnits: bigint[];
  /** Exact price of the segment with its surcharges, units. */
  units: bigint;
}
