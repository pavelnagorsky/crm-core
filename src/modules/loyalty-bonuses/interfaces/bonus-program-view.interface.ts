import { BonusProgramWithLevels } from './bonus-program-with-levels.interface.js';

/** The program of a brand for the cabinet. */
export interface BonusProgramView {
  /** Null - never set up. */
  program: BonusProgramWithLevels | null;
  currency: string;
  /** Clients per level id. */
  clientsCount: ReadonlyMap<string, number>;
}
