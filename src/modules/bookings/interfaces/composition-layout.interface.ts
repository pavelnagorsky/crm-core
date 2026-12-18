import { LineTiming } from '../../calendar/interfaces/line-timing.interface.js';

/**
 * How the lines of a booking are laid (docs/resources-rental-tech.md, 5.1): the timing of every saved item
 * (null for a custom time booking) and the new lengths and guests the edit gives some of them.
 */
export interface CompositionLayout {
  timings: ReadonlyMap<string, LineTiming | null>;
  /** Item id -> the new service length; an item whose length does not change is not here. */
  durations: ReadonlyMap<string, number>;
  /** Item id -> the new guests of a resource line; an item whose guests do not change is not here. */
  people: ReadonlyMap<string, number>;
}
