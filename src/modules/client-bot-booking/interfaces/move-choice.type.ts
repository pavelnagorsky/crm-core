import { FreeTimeWish } from './free-time-wish.interface.js';
import { MoveTarget } from './move-target.interface.js';

/** Buttons of a move. */
export type MoveChoice =
  | ({ do: 'moveDay'; bookingId: string } & FreeTimeWish)
  | { do: 'moveTo'; bookingId: string; to: MoveTarget }
  | { do: 'moveYes'; bookingId: string; to: MoveTarget };
