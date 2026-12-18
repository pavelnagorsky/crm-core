import { SegmentPrice } from './segment-price.interface.js';

/** The part of an hourly line a rule covers by its time conditions. */
export interface RuleCoverage {
  segments: SegmentPrice[];
  minutes: number;
  /** Price of the covered segments with their surcharges, half up, minor units. */
  price: number;
}
