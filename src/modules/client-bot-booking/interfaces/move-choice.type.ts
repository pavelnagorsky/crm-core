import { MoveTarget } from './move-target.interface.js';

/** Buttons of a move. */
export type MoveChoice =
  | { do: 'moveDay'; bookingId: string; from: string }
  | { do: 'moveTo'; bookingId: string; to: MoveTarget }
  | { do: 'moveYes'; bookingId: string; to: MoveTarget };
