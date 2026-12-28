import { FreeTimeWish } from './free-time-wish.interface.js';
import { VisitRequest } from './visit-request.interface.js';

/** A numbered button of a message with times. */
export type VisitChoice =
  | { do: 'visit'; locationId: string; request: VisitRequest }
  | {
      do: 'times';
      locationId: string;
      request: VisitRequest;
      wish: FreeTimeWish;
    };
