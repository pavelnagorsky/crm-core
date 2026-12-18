import { RuleTargetContext } from '../compile/interfaces/rule-target-context.interface.js';
import { RangeLinePrice } from './range-line-price.interface.js';

/**
 * A priced unit of a visit as rule checks see it: a FIXED bundle package or one line, with its time
 * (the segments of an hourly line, else the visit start) and its service time.
 */
export interface PricedUnit {
  context: RuleTargetContext;
  staffIds: (string | null)[];
  clientShare: boolean;
  /** Null: the rules go by the visit start. */
  range: RangeLinePrice | null;
  /** For minDurationMinutes; null - not known. */
  serviceMinutes: number | null;
}
