import { LineTiming } from './line-timing.interface.js';

/** A line at its start and the staff who could take it. */
export interface LineCandidates<T extends { id: string }> extends LineTiming {
  candidates: readonly T[];
  startAt: Date;
}
