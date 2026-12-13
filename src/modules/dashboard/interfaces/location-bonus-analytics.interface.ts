import { BonusMovementHere } from '../../loyalty/interfaces/bonus-movement-here.interface.js';
import { ResolvedRange } from './resolved-range.interface.js';

export interface LocationBonusAnalytics {
  range: ResolvedRange;
  movement: BonusMovementHere;
}
