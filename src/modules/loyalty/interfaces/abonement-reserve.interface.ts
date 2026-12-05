import { AbonementHeldItem } from './abonement-held-item.interface.js';

/** The reserve of abonements: the items holding visits and their count by counter id. */
export interface AbonementReserve {
  /** Earliest first. */
  held: AbonementHeldItem[];
  byCounter: Map<string, number>;
}
