import { BonusLevelData } from './bonus-level-data.interface.js';

/** How a save changes the levels: each level of the request at its place, and the levels it drops. */
export interface BonusLevelsPlan {
  /** In the order of the request; `sortOrder` is the index. */
  levels: BonusLevelData[];
  /** Saved levels the request no longer has. */
  deletedIds: string[];
}
