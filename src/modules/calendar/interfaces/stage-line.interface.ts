import { LineTiming } from './line-timing.interface.js';

/** A line of a visit for the stage layout: its stage and the time it takes. */
export interface StageLine extends LineTiming {
  stage: number;
}
