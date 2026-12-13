import { BonusProgramWithLevels } from './bonus-program-with-levels.interface.js';

/** A program save: what was there and what is now. */
export interface BonusProgramSaved {
  before: BonusProgramWithLevels | null;
  after: BonusProgramWithLevels;
  deletedLevelIds: string[];
}
