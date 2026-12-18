import { SegmentPrice } from './segment-price.interface.js';

/** An hourly line priced by its segments (docs/resources-rental-tech.md, 5.2). */
export interface RangeLinePrice {
  segments: SegmentPrice[];
  /** Service time of the line, minutes. */
  minutes: number;
  /** listPrice before the rounding step, minor units. */
  listBeforeStep: number;
}
